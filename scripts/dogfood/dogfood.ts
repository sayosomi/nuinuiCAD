import { execFile, execFileSync, spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { Buffer } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DOGFOOD_SCHEMA_VERSION = 1;
export const DOGFOOD_DIRECTORY_NAME = "dogfood";
export const CURRENT_SELECTION_FILE = "current.json";
export const SNAPSHOT_METADATA_FILE = "snapshot.json";

const sourceRepositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requiredExtensionFiles = [
  "package.json",
  "language-configuration.json",
  "dist/extension.js",
  "dist/webview.js",
  "dist/webview.css"
] as const;
const japaneseLanguagePackId = "MS-CEINTL.vscode-language-pack-ja";
const isolatedSessionParentPath = "/private/tmp";
const macOSIpcSocketPathByteLimit = 103;
const representativeMainIpcSocketSuffix = "1.14-main.sock";
const representativeTemporaryIpcSocketSuffix = "vscode-ipc-00000000-0000-4000-8000-000000000000.sock";

export type SnapshotMetadata = {
  schemaVersion: typeof DOGFOOD_SCHEMA_VERSION;
  identity: string;
  gitSha: string;
  platform: string;
  architecture: string;
  extensionPath: "extension";
  evaluatorPath: string;
  files: Record<string, string>;
};

export type CurrentSelection = {
  schemaVersion: typeof DOGFOOD_SCHEMA_VERSION;
  identity: string;
};

export type BuildDogfoodOptions = {
  root?: string;
  testedHead?: string;
  repositoryPath?: string;
};

export type LaunchDogfoodOptions = {
  root?: string;
  testedSha?: string;
  isolated?: boolean;
  locale?: "ja";
  target?: string;
};

export type ValidatedMacApplication = {
  executablePath: string;
  cliPath: string;
};

export type DogfoodFileSystem = Pick<typeof fs,
  | "chmodSync"
  | "closeSync"
  | "copyFileSync"
  | "existsSync"
  | "lstatSync"
  | "mkdirSync"
  | "mkdtempSync"
  | "openSync"
  | "readFileSync"
  | "realpathSync"
  | "readdirSync"
  | "renameSync"
  | "rmSync"
  | "statSync"
  | "unlinkSync"
  | "writeFileSync"
>;

export type DogfoodSpawnOptions = {
  env: NodeJS.ProcessEnv;
  stdio: "inherit";
};

export type DogfoodExecFileOptions = {
  env?: NodeJS.ProcessEnv;
};

export type DogfoodDependencies = {
  fileSystem: DogfoodFileSystem;
  homeDirectory: () => string;
  workingDirectory: () => string;
  platform: string;
  architecture: string;
  environment: NodeJS.ProcessEnv;
  createTemporaryId: () => string;
  fetchOrigin: (repositoryPath: string) => void;
  getBranch: (repositoryPath: string) => string;
  getWorkingTreeStatus: (repositoryPath: string) => string;
  getHeadSha: (repositoryPath: string) => string;
  getOriginMainSha: (repositoryPath: string) => string;
  readProcessList: () => string;
  readMacExecutables: () => string;
  readMacArguments: (pid: number) => string[];
  buildVscode: (repositoryPath: string) => void;
  buildEvaluator: (repositoryPath: string) => void;
  spawn: (command: string, args: string[], options: DogfoodSpawnOptions) => Pick<ChildProcess, "once">;
  executeFile: (command: string, args: string[], options?: DogfoodExecFileOptions) => Promise<{ stdout: string; stderr: string }>;
  validateMacApplication?: (appPath: string) => Promise<ValidatedMacApplication>;
  print: (message: string) => void;
};

export type DogfoodDependencyOverrides = Partial<DogfoodDependencies> & { repositoryPath?: string };

export type ParsedBuildArguments = { root?: string; testedHead?: string };
export type ParsedLaunchArguments = { root?: string; testedSha?: string; isolated?: boolean; locale?: "ja"; target?: string };

const runGitText = (repositoryPath: string, args: string[]): string =>
  execFileSync("git", args, { cwd: repositoryPath, encoding: "utf8" });

const executeFile = (
  command: string,
  args: string[],
  options: DogfoodExecFileOptions = {}
): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolveOutput, rejectOutput) => {
    execFile(command, args, { encoding: "utf8", ...options }, (error, stdout, stderr) => {
      if (error) {
        const details = String(stderr).trim();
        rejectOutput(new Error(details ? `${error.message}\n${details}` : error.message, { cause: error }));
        return;
      }
      resolveOutput({ stdout: String(stdout), stderr: String(stderr) });
    });
  });

const defaultDependencies = (): DogfoodDependencies => ({
  fileSystem: fs,
  homeDirectory: homedir,
  workingDirectory: process.cwd,
  platform: process.platform,
  architecture: process.arch,
  environment: process.env,
  createTemporaryId: randomUUID,
  fetchOrigin: (repositoryPath) => {
    execFileSync("git", ["fetch", "origin"], { cwd: repositoryPath, stdio: "inherit" });
  },
  getBranch: (repositoryPath) => runGitText(repositoryPath, ["branch", "--show-current"]).trim(),
  getWorkingTreeStatus: (repositoryPath) => runGitText(repositoryPath, ["status", "--porcelain=v1", "--untracked-files=all"]).trimEnd(),
  getHeadSha: (repositoryPath) => runGitText(repositoryPath, ["rev-parse", "HEAD"]).trim(),
  getOriginMainSha: (repositoryPath) => runGitText(repositoryPath, ["rev-parse", "refs/remotes/origin/main"]).trim(),
  readProcessList: () => {
    if (process.platform !== "darwin") throw new Error(`Process inspection is unsupported on ${process.platform}`);
    return execFileSync("/bin/ps", ["-axww", "-o", "pid=", "-o", "ppid=", "-o", "command="], { encoding: "utf8" });
  },
  readMacExecutables: () => {
    const uid = currentUserId();
    if (uid === undefined) throw new Error("Cannot determine current user");
    return execFileSync("/bin/ps", ["-U", String(uid), "-ww", "-o", "pid=", "-o", "ppid=", "-o", "comm="], { encoding: "utf8" });
  },
  readMacArguments: (pid) => {
    const helper = join(sourceRepositoryRoot, "scripts", "dogfood", "macProcessArguments.py");
    try {
      const output = execFileSync("/usr/bin/python3", ["-I", "-S", helper, String(pid)], { encoding: "utf8", stdio: "pipe" });
      return JSON.parse(output) as string[];
    } catch (error) {
      throw new Error(`VS Code (PID ${pid}) の起動引数を取得できません。作業を保存し、VS Code を ⌘Q で完全に終了してから再実行してください。`, { cause: error });
    }
  },
  buildVscode: (repositoryPath) => {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    execFileSync(npm, ["run", "build:vscode"], { cwd: repositoryPath, stdio: "inherit" });
  },
  buildEvaluator: (repositoryPath) => {
    execFileSync("cargo", ["build", "--release", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], {
      cwd: repositoryPath,
      stdio: "inherit"
    });
    // The native build has resolved the lock. Package the same revision's
    // geometry WASM in the immutable extension runtime (not a fetched binary).
    // Historical snapshots without the preview feature remain buildable.
    const extensionManifest=JSON.parse(fs.readFileSync(join(repositoryPath,"vscode-extension/package.json"),"utf8"));
    if(extensionManifest.nuinuiPatternRuntime!==true)return;
    execFileSync("cargo", ["rustc", "--locked", "--manifest-path", "rust-evaluator/Cargo.toml", "--lib", "--release", "--target", "wasm32-unknown-unknown", "--target-dir", "rust-evaluator/target", "--crate-type", "cdylib"], {
      cwd: repositoryPath, stdio: "inherit"
    });
    fs.copyFileSync(join(repositoryPath,"rust-evaluator/target/wasm32-unknown-unknown/release/nuinuicad_rust_evaluator.wasm"),join(repositoryPath,"vscode-extension/dist/pattern-runtime/geometry.wasm"));
  },
  spawn: (command, args, options) => nodeSpawn(command, args, options),
  executeFile,
  print: (message) => console.log(message)
});

const withDependencies = (overrides: DogfoodDependencyOverrides = {}): DogfoodDependencies => {
  const dependencies = { ...defaultDependencies(), ...overrides };
  if (overrides.validateMacApplication === undefined) {
    dependencies.validateMacApplication = (appPath) => validateMacApplication(appPath, dependencies);
  }
  return dependencies;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const assertExactKeys = (value: Record<string, unknown>, keys: readonly string[], label: string): void => {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new Error(`${label} has an unsupported or missing field`);
  }
};

const isFullGitSha = (value: string): boolean => /^[0-9a-f]{40}$/.test(value);
const isPlatformOrArchitecture = (value: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) && value !== "." && value !== "..";

const isolatedEnvironmentVariables = [
  "ELECTRON_RUN_AS_NODE",
  "VSCODE_IPC_HOOK_CLI",
  "VSCODE_IPC_HOOK",
  "VSCODE_PORTABLE",
  "VSCODE_DEV"
] as const;

const createIsolatedChildEnvironment = (
  environment: NodeJS.ProcessEnv,
  temporaryPath: string
): NodeJS.ProcessEnv => {
  const childEnvironment = { ...environment };
  for (const variable of isolatedEnvironmentVariables) delete childEnvironment[variable];
  childEnvironment.TMPDIR = temporaryPath;
  childEnvironment.XDG_RUNTIME_DIR = temporaryPath;
  return childEnvironment;
};

export const createSnapshotIdentity = (gitSha: string, platform: string, architecture: string): string => {
  if (!isFullGitSha(gitSha)) throw new Error(`Expected a full lowercase 40-character Git SHA, received: ${gitSha}`);
  if (!isPlatformOrArchitecture(platform)) throw new Error(`Invalid snapshot platform: ${platform}`);
  if (!isPlatformOrArchitecture(architecture)) throw new Error(`Invalid snapshot architecture: ${architecture}`);
  return `${gitSha}-${platform}-${architecture}`;
};

export const defaultDogfoodRoot = (homeDirectory = homedir()): string =>
  resolve(homeDirectory, ".nuinuicad", DOGFOOD_DIRECTORY_NAME);

export const resolveDogfoodRoot = (
  rootOverride: string | undefined,
  dependencies: Pick<DogfoodDependencies, "homeDirectory" | "workingDirectory">
): string => {
  const selected = rootOverride ?? defaultDogfoodRoot(dependencies.homeDirectory());
  return isAbsolute(selected) ? resolve(selected) : resolve(dependencies.workingDirectory(), selected);
};

export const parseBuildArguments = (argv: readonly string[]): ParsedBuildArguments => {
  let root: string | undefined;
  let testedHead: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--root") {
      if (root !== undefined) throw new Error("Use --root at most once");
      const value = argv[index + 1];
      if (value === undefined || value === "" || value.startsWith("-")) throw new Error("Missing path after --root");
      root = value;
      index += 1;
    } else if (argument === "--tested-head") {
      if (testedHead !== undefined) throw new Error("Use --tested-head at most once");
      const value = argv[index + 1];
      if (value === undefined || value === "" || value.startsWith("-")) throw new Error("Missing SHA after --tested-head");
      if (!isFullGitSha(value)) throw new Error("--tested-head must be a full lowercase 40-character Git SHA");
      testedHead = value;
      index += 1;
    } else if (argument.startsWith("-")) {
      throw new Error(`Unknown dogfood:build option: ${argument}`);
    } else {
      throw new Error(`dogfood:build does not accept a positional target: ${argument}`);
    }
  }
  return {
    ...(root === undefined ? {} : { root }),
    ...(testedHead === undefined ? {} : { testedHead })
  };
};

export const parseLaunchArguments = (argv: readonly string[]): ParsedLaunchArguments => {
  let root: string | undefined;
  let testedSha: string | undefined;
  let isolated = false;
  let locale: "ja" | undefined;
  const targets: string[] = [];
  let positionalOnly = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!positionalOnly && argument === "--") {
      positionalOnly = true;
    } else if (!positionalOnly && argument === "--root") {
      if (root !== undefined) throw new Error("Use --root at most once");
      const value = argv[index + 1];
      if (value === undefined || value === "" || value.startsWith("-")) throw new Error("Missing path after --root");
      root = value;
      index += 1;
    } else if (!positionalOnly && argument === "--tested-sha") {
      if (testedSha !== undefined) throw new Error("Use --tested-sha at most once");
      const value = argv[index + 1];
      if (value === undefined || value === "" || value.startsWith("-")) throw new Error("Missing SHA after --tested-sha");
      if (!isFullGitSha(value)) throw new Error("--tested-sha must be a full lowercase 40-character Git SHA");
      testedSha = value;
      index += 1;
    } else if (!positionalOnly && argument === "--isolated") {
      if (isolated) throw new Error("Use --isolated at most once");
      isolated = true;
    } else if (!positionalOnly && argument === "--locale") {
      if (locale !== undefined) throw new Error("Use --locale at most once");
      const value = argv[index + 1];
      if (value === undefined || value === "" || value.startsWith("-")) throw new Error("Missing locale after --locale");
      if (value !== "ja") throw new Error(`Unsupported dogfood:launch locale: ${value}`);
      locale = value;
      index += 1;
    } else if (!positionalOnly && argument.startsWith("-")) {
      throw new Error(`Unknown dogfood:launch option: ${argument}`);
    } else {
      targets.push(argument);
    }
  }
  if (targets.length > 1) throw new Error("dogfood:launch accepts at most one file or workspace target");
  if (locale !== undefined && !isolated) throw new Error("--locale requires --isolated");
  if (isolated && testedSha === undefined) throw new Error("--isolated requires --tested-sha");
  return {
    ...(root === undefined ? {} : { root }),
    ...(testedSha === undefined ? {} : { testedSha }),
    ...(isolated ? { isolated } : {}),
    ...(locale === undefined ? {} : { locale }),
    ...(targets[0] === undefined ? {} : { target: targets[0] })
  };
};

const assertSourcePreconditions = (
  repositoryPath: string,
  dependencies: DogfoodDependencies,
  testedHead?: string
): string => {
  try {
    dependencies.fetchOrigin(repositoryPath);
  } catch (error) {
    throw new Error(`Could not fetch origin before dogfood build: ${errorMessage(error)}`, { cause: error });
  }

  if (testedHead === undefined) {
    const branch = dependencies.getBranch(repositoryPath);
    if (branch !== "main") {
      throw new Error(`dogfood:build requires branch main; current branch is ${branch || "detached HEAD"}`);
    }
  }
  const status = dependencies.getWorkingTreeStatus(repositoryPath);
  if (status !== "") {
    throw new Error(`dogfood:build requires a clean working tree; git status reports:\n${status}`);
  }
  const headSha = dependencies.getHeadSha(repositoryPath);
  if (!isFullGitSha(headSha)) throw new Error(`HEAD is not a full lowercase 40-character Git SHA: ${headSha}`);
  if (testedHead !== undefined) {
    if (headSha !== testedHead) {
      throw new Error(`dogfood:build requires HEAD to equal --tested-head; HEAD=${headSha}, tested-head=${testedHead}`);
    }
    return headSha;
  }
  const originMainSha = dependencies.getOriginMainSha(repositoryPath);
  if (!isFullGitSha(originMainSha)) throw new Error(`origin/main is not a full lowercase 40-character Git SHA: ${originMainSha}`);
  if (headSha !== originMainSha) {
    throw new Error(`dogfood:build requires HEAD to equal freshly fetched origin/main; HEAD=${headSha}, origin/main=${originMainSha}`);
  }
  return headSha;
};

const assertSourceUnchanged = (
  repositoryPath: string,
  expectedSha: string,
  dependencies: DogfoodDependencies,
  boundary: "publish" | "select"
): void => {
  const actualSha = dependencies.getHeadSha(repositoryPath);
  const status = dependencies.getWorkingTreeStatus(repositoryPath);
  if (!isFullGitSha(actualSha) || actualSha !== expectedSha) {
    throw new Error(`dogfood source HEAD changed; expected ${expectedSha}, received ${actualSha || "<empty>"}`);
  }
  if (status !== "") {
    throw new Error(
      `dogfood build left the source checkout dirty; refusing to ${boundary} a snapshot. git status reports:\n${status}`
    );
  }
};

const throwIfNotExists = (fileSystem: DogfoodFileSystem, path: string, label: string): void => {
  let stat: fs.Stats;
  try {
    stat = fileSystem.lstatSync(path);
  } catch (error) {
    if (isMissingPathError(error)) throw new Error(`Missing ${label}: ${path}`, { cause: error });
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`Expected ${label} to be a regular file: ${path}`);
};

const isMissingPathError = (error: unknown): boolean =>
  isRecord(error) && error.code === "ENOENT";

const compareStrings = (left: string, right: string): number => left < right ? -1 : left > right ? 1 : 0;

const collectTreeFiles = (rootPath: string, prefix: string, fileSystem: DogfoodFileSystem): string[] => {
  let rootStat: fs.Stats;
  try {
    rootStat = fileSystem.lstatSync(rootPath);
  } catch (error) {
    if (isMissingPathError(error)) return [];
    throw error;
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error(`Expected a runtime resource directory: ${rootPath}`);

  const files: string[] = [];
  const walk = (directory: string, relativeDirectory: string): void => {
    const entries = fileSystem.readdirSync(directory, { withFileTypes: true }).sort((left, right) => compareStrings(left.name, right.name));
    for (const entry of entries) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      const absolutePath = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Runtime resources cannot contain symbolic links: ${absolutePath}`);
      if (entry.isDirectory()) walk(absolutePath, relativePath);
      else if (entry.isFile()) files.push(`${prefix}/${relativePath}`);
      else throw new Error(`Runtime resources must be regular files or directories: ${absolutePath}`);
    }
  };
  walk(rootPath, "");
  return files;
};

const patternRuntimeFixedFiles = ["dist/pattern-webview/webview.js", "dist/pattern-webview/webview.css", "dist/pattern-runtime/compiler.mjs",
  "dist/pattern-runtime/geometry.wasm", "dist/pattern-runtime/node_modules/esbuild/package.json",
  "dist/pattern-runtime/node_modules/esbuild/LICENSE.md", "dist/pattern-runtime/node_modules/esbuild/lib/main.js",
  "dist/pattern-runtime/node_modules/typescript/package.json", "dist/pattern-runtime/node_modules/typescript/LICENSE.txt",
  "dist/pattern-runtime/node_modules/typescript/ThirdPartyNoticeText.txt", "dist/pattern-runtime/node_modules/typescript/lib/typescript.js",
  "dist/pattern-runtime/node_modules/typescript/lib/lib.es2023.d.ts"] as const;
const nativePatternFiles = (platform:string,architecture:string) => [
  `dist/pattern-runtime/node_modules/@esbuild/${platform}-${architecture}/package.json`,
  `dist/pattern-runtime/node_modules/@esbuild/${platform}-${architecture}/${platform==="win32"?"esbuild.exe":"bin/esbuild"}`
];
const isPatternRuntimeFile=(path:string,platform:string,architecture:string)=>
  patternRuntimeFixedFiles.some(file=>path===file)||nativePatternFiles(platform,architecture).includes(path)||
  /^dist\/pattern-runtime\/node_modules\/typescript\/lib\/lib\.[a-zA-Z0-9_.-]+\.d\.ts$/.test(path);
const collectExtensionSources = (extensionSource: string, platform:string,architecture:string,fileSystem: DogfoodFileSystem): string[] => {
  const files = new Set<string>();
  for (const relativePath of requiredExtensionFiles) {
    const sourcePath = join(extensionSource, ...relativePath.split("/"));
    throwIfNotExists(fileSystem, sourcePath, `required extension runtime file ${relativePath}`);
    files.add(`extension/${relativePath}`);
  }

  const manifest=readJson(fileSystem,join(extensionSource,"package.json"),"extension package.json");
  if(isRecord(manifest)&&manifest.nuinuiPatternRuntime===true){
    const entries=collectTreeFiles(join(extensionSource,"dist/pattern-runtime"),"extension/dist/pattern-runtime",fileSystem);
    for(const file of entries){
      if(!isPatternRuntimeFile(file.slice("extension/".length),platform,architecture))throw new Error(`Unexpected pattern runtime file: ${file}`);
      files.add(file);
    }
    for(const path of [...patternRuntimeFixedFiles,...nativePatternFiles(platform,architecture)]){
      throwIfNotExists(fileSystem,join(extensionSource,path),`required pattern runtime file ${path}`);
      files.add(`extension/${path}`);
    }
  }

  const rootEntries = fileSystem.readdirSync(extensionSource, { withFileTypes: true });
  for (const entry of rootEntries) {
    if (!/^package\.nls.*\.json$/.test(entry.name)) continue;
    const sourcePath = join(extensionSource, entry.name);
    if (entry.isSymbolicLink() || !entry.isFile()) throw new Error(`Localized package resource must be a regular file: ${sourcePath}`);
    files.add(`extension/${entry.name}`);
  }

  // The current build must ship the standalone calibration Source. Older
  // already-verified snapshots may predate it, so keep their manifest valid.
  const calibrationSource = "media/print-calibration-A4.nui";
  throwIfNotExists(fileSystem, join(extensionSource, calibrationSource), `required extension runtime file ${calibrationSource}`);

  for (const directoryName of ["syntaxes", "media"]) {
    for (const relativePath of collectTreeFiles(join(extensionSource, directoryName), `extension/${directoryName}`, fileSystem)) {
      files.add(relativePath);
    }
  }

  return [...files].sort(compareStrings);
};

const evaluatorRelativePath = (platform: string): string =>
  platform === "win32" ? "bin/evaluation_stdio.exe" : "bin/evaluation_stdio";

const safeRuntimePath = (relativePath: string): boolean => {
  if (relativePath.includes("\\") || relativePath.startsWith("/")) return false;
  const parts = relativePath.split("/");
  return parts.length > 0 && parts.every((part) => part !== "" && part !== "." && part !== "..");
};

const isRuntimeAllowlisted = (relativePath: string, platform: string,architecture:string): boolean => {
  if (relativePath === evaluatorRelativePath(platform)) return true;
  if (requiredExtensionFiles.some((file) => relativePath === `extension/${file}`)) return true;
  if(relativePath.startsWith("extension/")&&isPatternRuntimeFile(relativePath.slice("extension/".length),platform,architecture))return true;
  return /^extension\/package\.nls.*\.json$/.test(relativePath) ||
    /^extension\/(?:syntaxes|media)\/.+/.test(relativePath);
};

const pathExists = (fileSystem: DogfoodFileSystem, path: string): boolean => {
  try {
    fileSystem.lstatSync(path);
    return true;
  } catch (error) {
    if (isMissingPathError(error)) return false;
    throw error;
  }
};

const runtimeFilePath = (snapshotPath: string, relativePath: string): string =>
  join(snapshotPath, ...relativePath.split("/"));

const hashFile = (fileSystem: DogfoodFileSystem, path: string): string =>
  createHash("sha256").update(fileSystem.readFileSync(path)).digest("hex");

const makeMetadata = (
  identity: string,
  gitSha: string,
  platform: string,
  architecture: string,
  files: Record<string, string>
): SnapshotMetadata => ({
  schemaVersion: DOGFOOD_SCHEMA_VERSION,
  identity,
  gitSha,
  platform,
  architecture,
  extensionPath: "extension",
  evaluatorPath: evaluatorRelativePath(platform),
  files
});

const copyRuntimeFiles = (
  repositoryPath: string,
  temporarySnapshotPath: string,
  platform: string,
  architecture:string,
  fileSystem: DogfoodFileSystem
): Record<string, string> => {
  const extensionSource = join(repositoryPath, "vscode-extension");
  const sourceFiles = collectExtensionSources(extensionSource,platform,architecture,fileSystem);
  const evaluatorPath = join(repositoryPath, "rust-evaluator", "target", "release", platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio");
  throwIfNotExists(fileSystem, evaluatorPath, "release evaluation_stdio binary");
  const runtimeFiles = [...sourceFiles, evaluatorRelativePath(platform)].sort(compareStrings);
  const manifest: Record<string, string> = {};

  for (const relativePath of runtimeFiles) {
    const sourcePath = relativePath === evaluatorRelativePath(platform)
      ? evaluatorPath
      : join(extensionSource, ...relativePath.slice("extension/".length).split("/"));
    const sourceStat = fileSystem.statSync(sourcePath);
    const destinationPath = runtimeFilePath(temporarySnapshotPath, relativePath);
    fileSystem.mkdirSync(dirname(destinationPath), { recursive: true });
    fileSystem.copyFileSync(sourcePath, destinationPath);
    fileSystem.chmodSync(destinationPath, sourceStat.mode & 0o777);
    manifest[relativePath] = hashFile(fileSystem, destinationPath);
  }
  return manifest;
};

const readJson = (fileSystem: DogfoodFileSystem, path: string, label: string): unknown => {
  let source: string;
  try {
    source = fileSystem.readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(`Could not read ${label}: ${errorMessage(error)}`, { cause: error });
  }
  try {
    return JSON.parse(source) as unknown;
  } catch (error) {
    throw new Error(`Malformed ${label}: ${errorMessage(error)}`, { cause: error });
  }
};

const metadataFromUnknown = (value: unknown): SnapshotMetadata => {
  if (!isRecord(value)) throw new Error("Malformed snapshot metadata: expected a JSON object");
  assertExactKeys(value, ["schemaVersion", "identity", "gitSha", "platform", "architecture", "extensionPath", "evaluatorPath", "files"], "Snapshot metadata");
  if (value.schemaVersion !== DOGFOOD_SCHEMA_VERSION) throw new Error(`Unsupported snapshot schema version: ${String(value.schemaVersion)}`);
  if (typeof value.identity !== "string" || typeof value.gitSha !== "string" || typeof value.platform !== "string" || typeof value.architecture !== "string") {
    throw new Error("Malformed snapshot metadata: identity, Git SHA, platform, and architecture must be strings");
  }
  if (!isRecord(value.files) || typeof value.extensionPath !== "string" || typeof value.evaluatorPath !== "string") {
    throw new Error("Malformed snapshot metadata: paths and runtime file manifest are required");
  }
  const files = Object.create(null) as Record<string, string>;
  for (const [path, hash] of Object.entries(value.files)) {
    if (typeof hash !== "string") throw new Error(`Malformed SHA-256 entry for ${path}`);
    files[path] = hash;
  }
  return {
    schemaVersion: DOGFOOD_SCHEMA_VERSION,
    identity: value.identity,
    gitSha: value.gitSha,
    platform: value.platform,
    architecture: value.architecture,
    extensionPath: value.extensionPath as "extension",
    evaluatorPath: value.evaluatorPath,
    files
  };
};

const currentSelectionFromUnknown = (value: unknown): CurrentSelection => {
  if (!isRecord(value)) throw new Error("Malformed current.json: expected a JSON object");
  assertExactKeys(value, ["schemaVersion", "identity"], "current.json");
  if (value.schemaVersion !== DOGFOOD_SCHEMA_VERSION) throw new Error(`Unsupported current.json schema version: ${String(value.schemaVersion)}`);
  if (typeof value.identity !== "string" || !/^[0-9a-f]{40}-[A-Za-z0-9][A-Za-z0-9._-]*-[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value.identity)) {
    throw new Error("Malformed current.json: snapshot identity is invalid");
  }
  return { schemaVersion: DOGFOOD_SCHEMA_VERSION, identity: value.identity };
};

const expectedDirectoriesForFiles = (files: readonly string[]): string[] => {
  const directories = new Set<string>();
  for (const path of files) {
    const segments = path.split("/");
    for (let index = 1; index < segments.length; index += 1) directories.add(segments.slice(0, index).join("/"));
  }
  return [...directories].sort(compareStrings);
};

const scanSnapshotTree = (
  snapshotPath: string,
  fileSystem: DogfoodFileSystem
): { files: string[]; directories: string[] } => {
  const rootStat = fileSystem.lstatSync(snapshotPath);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error(`Snapshot must be a real directory: ${snapshotPath}`);
  const files: string[] = [];
  const directories: string[] = [];
  const walk = (directory: string, relativeDirectory: string): void => {
    const entries = fileSystem.readdirSync(directory, { withFileTypes: true }).sort((left, right) => compareStrings(left.name, right.name));
    for (const entry of entries) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      const absolutePath = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Snapshot cannot contain symbolic links: ${absolutePath}`);
      if (entry.isDirectory()) {
        directories.push(relativePath);
        walk(absolutePath, relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      } else {
        throw new Error(`Snapshot may contain only regular files and directories: ${absolutePath}`);
      }
    }
  };
  walk(snapshotPath, "");
  return { files: files.sort(compareStrings), directories: directories.sort(compareStrings) };
};

const packageResourcePath = (value: string, label: string): string => {
  const normalized = value.startsWith("./") ? value.slice(2) : value;
  if (!safeRuntimePath(normalized)) throw new Error(`Invalid extension package ${label} path: ${value}`);
  return `extension/${normalized}`;
};

const assertExtensionPackageResources = (
  snapshotPath: string,
  metadata: SnapshotMetadata,
  fileSystem: DogfoodFileSystem
): void => {
  const packagePath = runtimeFilePath(snapshotPath, "extension/package.json");
  const extensionPackage = readJson(fileSystem, packagePath, "extension package.json");
  if (!isRecord(extensionPackage) || extensionPackage.main !== "./dist/extension.js") {
    throw new Error("Snapshot extension package must use ./dist/extension.js as its entrypoint");
  }
  if(extensionPackage.nuinuiPatternRuntime===true){
    for(const file of [...patternRuntimeFixedFiles,...nativePatternFiles(metadata.platform,metadata.architecture)]){
      if(!Object.hasOwn(metadata.files,`extension/${file}`))throw new Error(`Snapshot is missing required TS runtime file: ${file}`);
    }
  }else if(Object.keys(metadata.files).some(path=>path.startsWith("extension/dist/pattern-runtime/")||path.startsWith("extension/dist/pattern-webview/"))){
    throw new Error("Snapshot contains undeclared TS runtime resources");
  }
  const contributes = isRecord(extensionPackage.contributes) ? extensionPackage.contributes : undefined;
  if (!contributes) throw new Error("Snapshot extension package is missing contributes resources");
  const resourcePaths: string[] = [];
  const languages = contributes.languages;
  if (!Array.isArray(languages) || languages.length === 0) throw new Error("Snapshot extension package is missing language configuration resources");
  for (const language of languages) {
    if (!isRecord(language) || typeof language.configuration !== "string") continue;
    resourcePaths.push(packageResourcePath(language.configuration, "language configuration"));
  }
  if (resourcePaths.length === 0) throw new Error("Snapshot extension package is missing language configuration resources");

  const grammars = contributes.grammars;
  if (!Array.isArray(grammars) || grammars.length === 0) throw new Error("Snapshot extension package is missing syntax grammar resources");
  let grammarPathCount = 0;
  for (const grammar of grammars) {
    if (!isRecord(grammar) || typeof grammar.path !== "string") continue;
    resourcePaths.push(packageResourcePath(grammar.path, "grammar"));
    grammarPathCount += 1;
  }
  if (grammarPathCount === 0) throw new Error("Snapshot extension package is missing syntax grammar resources");

  const collectIcons = (value: unknown, key?: string, nestedUnderIcon = false): void => {
    if (typeof value === "string") {
      if (nestedUnderIcon && (value.startsWith("./") || value.startsWith("media/"))) {
        resourcePaths.push(packageResourcePath(value, "icon"));
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => collectIcons(entry, key, nestedUnderIcon));
      return;
    }
    if (isRecord(value)) {
      for (const [childKey, childValue] of Object.entries(value)) {
        collectIcons(childValue, childKey, nestedUnderIcon || childKey === "icon");
      }
    }
  };
  collectIcons(contributes);

  for (const resourcePath of resourcePaths) {
    if (!Object.hasOwn(metadata.files, resourcePath)) throw new Error(`Snapshot is missing extension package resource: ${resourcePath}`);
  }
};

export type ValidateSnapshotOptions = {
  fileSystem?: DogfoodFileSystem;
  platform?: string;
  architecture?: string;
  expectedIdentity?: string;
  allowTemporaryDirectory?: boolean;
};

export const validateSnapshot = (snapshotPath: string, options: ValidateSnapshotOptions = {}): SnapshotMetadata => {
  const fileSystem = options.fileSystem ?? fs;
  const absoluteSnapshotPath = resolve(snapshotPath);
  const rawMetadata = readJson(fileSystem, join(absoluteSnapshotPath, SNAPSHOT_METADATA_FILE), "snapshot.json");
  const metadata = metadataFromUnknown(rawMetadata);
  if (!isFullGitSha(metadata.gitSha)) throw new Error(`Snapshot Git SHA is invalid: ${metadata.gitSha}`);
  if (metadata.identity !== createSnapshotIdentity(metadata.gitSha, metadata.platform, metadata.architecture)) {
    throw new Error("Snapshot identity does not match its Git SHA, platform, and architecture");
  }
  if (!options.allowTemporaryDirectory && basename(absoluteSnapshotPath) !== metadata.identity) {
    throw new Error("Snapshot directory name does not match its metadata identity");
  }
  if (options.expectedIdentity !== undefined && metadata.identity !== options.expectedIdentity) {
    throw new Error(`Selected snapshot identity mismatch: expected ${options.expectedIdentity}, received ${metadata.identity}`);
  }
  if (options.platform !== undefined && metadata.platform !== options.platform) {
    throw new Error(`Snapshot platform mismatch: snapshot=${metadata.platform}, current=${options.platform}`);
  }
  if (options.architecture !== undefined && metadata.architecture !== options.architecture) {
    throw new Error(`Snapshot architecture mismatch: snapshot=${metadata.architecture}, current=${options.architecture}`);
  }
  if (metadata.extensionPath !== "extension") throw new Error(`Unsupported extension runtime path: ${metadata.extensionPath}`);
  const expectedEvaluatorPath = evaluatorRelativePath(metadata.platform);
  if (metadata.evaluatorPath !== expectedEvaluatorPath) throw new Error(`Unsupported evaluator runtime path: ${metadata.evaluatorPath}`);

  const manifestPaths = Object.keys(metadata.files);
  if (manifestPaths.length === 0 || manifestPaths.some((path) => !safeRuntimePath(path))) {
    throw new Error("Snapshot runtime manifest contains an invalid or empty path set");
  }
  if (manifestPaths.some((path, index) => index > 0 && compareStrings(manifestPaths[index - 1] ?? "", path) >= 0)) {
    throw new Error("Snapshot runtime manifest paths are not in deterministic sorted order");
  }
  for (const [path, digest] of Object.entries(metadata.files)) {
    if (!isRuntimeAllowlisted(path, metadata.platform,metadata.architecture)) throw new Error(`Snapshot runtime manifest contains a disallowed file: ${path}`);
    if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error(`Snapshot runtime manifest contains an invalid SHA-256 digest for ${path}`);
  }

  const requiredRuntimeFiles = [
    ...requiredExtensionFiles.map((path) => `extension/${path}`),
    metadata.evaluatorPath
  ];
  for (const requiredPath of requiredRuntimeFiles) {
    if (!Object.hasOwn(metadata.files, requiredPath)) throw new Error(`Snapshot is missing required runtime file: ${requiredPath}`);
  }
  if (!manifestPaths.some((path) => path.startsWith("extension/syntaxes/"))) {
    throw new Error("Snapshot is missing syntax runtime resources under extension/syntaxes");
  }

  const { files: actualFiles, directories: actualDirectories } = scanSnapshotTree(absoluteSnapshotPath, fileSystem);
  const expectedFiles = [...manifestPaths, SNAPSHOT_METADATA_FILE].sort(compareStrings);
  if (actualFiles.length !== expectedFiles.length || actualFiles.some((path, index) => path !== expectedFiles[index])) {
    const missing = expectedFiles.filter((path) => !actualFiles.includes(path));
    const extra = actualFiles.filter((path) => !expectedFiles.includes(path));
    throw new Error(`Snapshot runtime file set differs from its manifest; missing=[${missing.join(", ")}], extra=[${extra.join(", ")}]`);
  }
  const expectedDirectories = expectedDirectoriesForFiles(expectedFiles);
  if (actualDirectories.length !== expectedDirectories.length || actualDirectories.some((path, index) => path !== expectedDirectories[index])) {
    throw new Error("Snapshot contains directories outside the manifest runtime allowlist");
  }

  for (const [relativePath, expectedHash] of Object.entries(metadata.files)) {
    const absolutePath = runtimeFilePath(absoluteSnapshotPath, relativePath);
    if (hashFile(fileSystem, absolutePath) !== expectedHash) throw new Error(`Snapshot content hash mismatch: ${relativePath}`);
  }

  const evaluatorStat = fileSystem.statSync(runtimeFilePath(absoluteSnapshotPath, metadata.evaluatorPath));
  if (metadata.platform !== "win32" && (evaluatorStat.mode & 0o111) === 0) {
    throw new Error(`Snapshot evaluator is not executable: ${metadata.evaluatorPath}`);
  }
  assertExtensionPackageResources(absoluteSnapshotPath, metadata, fileSystem);
  return metadata;
};

const makeCurrentSelection = (identity: string): CurrentSelection => ({
  schemaVersion: DOGFOOD_SCHEMA_VERSION,
  identity
});

const readCurrentIdentityIfValid = (root: string, fileSystem: DogfoodFileSystem): string | undefined => {
  const path = join(root, CURRENT_SELECTION_FILE);
  if (!pathExists(fileSystem, path)) return undefined;
  try {
    const stat = fileSystem.lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isFile()) return undefined;
    return currentSelectionFromUnknown(readJson(fileSystem, path, "current.json")).identity;
  } catch {
    return undefined;
  }
};

type SnapshotGarbageCandidate = {
  identity: string;
  path: string;
  realPath: string;
  birthtimeMs: number;
  platform: string;
  architecture: string;
};

type ProcessEvidence = {
  liveIdentities: Set<string>;
  ambiguousReason?: string;
  relevantSignature: string;
  ancestrySignature: string;
};

type DogfoodProcessOperation = "build" | "launch" | "ambiguous" | undefined;
type ProcessListRow = { pid: number; ppid: number; command: string };

const currentIdentityForGarbageCollection = (root: string, dependencies: DogfoodDependencies): string => {
  const currentPath = join(root, CURRENT_SELECTION_FILE);
  const stat = dependencies.fileSystem.lstatSync(currentPath);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error("current.json is not a regular file");
  return currentSelectionFromUnknown(readJson(dependencies.fileSystem, currentPath, "current.json")).identity;
};

const containsPathReference = (command: string, path: string): boolean => {
  let offset = 0;
  while (offset < command.length) {
    const index = command.indexOf(path, offset);
    if (index < 0) return false;
    const before = index === 0 ? "" : command[index - 1] ?? "";
    const afterIndex = index + path.length;
    const after = afterIndex >= command.length ? "" : command[afterIndex] ?? "";
    const startsAtBoundary = before === "" || /[\s'"=([{,;]/.test(before);
    const endsAtBoundary = after === "" || /[\s/'"),;\]}]/.test(after);
    if (startsAtBoundary && endsAtBoundary) return true;
    offset = index + 1;
  }
  return false;
};

const isVisualStudioCodeProcess = (command: string): boolean =>
  /Visual Studio Code(?:\.app)?|Code Helper|com\.microsoft\.VSCode|(?:^|\s)\/Code(?:\s|$)|(?:^|\s)\/code(?:\s|$)/i.test(command);

const dogfoodOperationFromCommand = (command: string): DogfoodProcessOperation => {
  const isBuild = /(?:^|[\s/])scripts\/dogfood\/build\.ts(?:[\s'"]|$)|(?:^|\s)dogfood:build(?:\s|$)/.test(command);
  const isLaunch = /(?:^|[\s/])scripts\/dogfood\/launch\.ts(?:[\s'"]|$)|(?:^|\s)dogfood:launch(?:\s|$)/.test(command);
  if (isBuild && isLaunch) return "ambiguous";
  if (isBuild) return "build";
  if (isLaunch) return "launch";
  return undefined;
};

const parseProcessList = (rawProcessList: string): ProcessListRow[] => {
  if (typeof rawProcessList !== "string" || rawProcessList.trim() === "") {
    throw new Error("process list was empty");
  }
  const processIds = new Set<number>();
  const records: ProcessListRow[] = [];
  for (const line of rawProcessList.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (!match) throw new Error("process list contained an unreadable row");
    const pid = Number(match[1]);
    const ppid = Number(match[2]);
    const command = match[3];
    if (!Number.isSafeInteger(pid) || pid < 0 || !Number.isSafeInteger(ppid) || ppid < 0 ||
        command === undefined || command.length === 0 || processIds.has(pid) ||
        (pid > 0 && pid === ppid) || (pid === 1 && ppid !== 0) || (pid === 0 && ppid !== 0)) {
      throw new Error("process list contained an invalid or duplicate process identity");
    }
    processIds.add(pid);
    records.push({ pid, ppid, command });
  }
  if (records.length === 0) throw new Error("process list contained no process rows");
  return records;
};

const inspectProcessEvidence = (
  rawProcessList: string,
  candidates: readonly SnapshotGarbageCandidate[],
  currentOperation: Exclude<DogfoodProcessOperation, "ambiguous" | undefined>
): ProcessEvidence => {
  const records = parseProcessList(rawProcessList);
  const recordsByPid = new Map(records.map((record) => [record.pid, record]));
  if (records.some((record) => record.ppid !== 0 && !recordsByPid.has(record.ppid))) {
    throw new Error("process list contained an unresolved parent process");
  }
  const currentProcess = recordsByPid.get(process.pid);
  if (currentProcess === undefined) throw new Error("current process was missing from process evidence");
  const ancestryRows: ProcessListRow[] = [];
  const ancestryPids = new Set<number>();
  let ancestorPid = currentProcess.ppid;
  while (ancestorPid !== 0) {
    if (ancestryPids.has(ancestorPid) || ancestorPid === currentProcess.pid) {
      throw new Error("current process ancestry contains a cycle");
    }
    const ancestor = recordsByPid.get(ancestorPid);
    if (ancestor === undefined) throw new Error("current process ancestry is incomplete");
    ancestryPids.add(ancestorPid);
    ancestryRows.push(ancestor);
    if (ancestor.pid === 1) break;
    ancestorPid = ancestor.ppid;
  }
  const rootProcess = ancestryRows.at(-1);
  if (rootProcess?.pid !== 1 || rootProcess.ppid !== 0) {
    throw new Error("current process ancestry did not reach the system process root");
  }

  const liveIdentities = new Set<string>();
  const relevantRecords: string[] = [];
  let ambiguousReason: string | undefined;
  for (const { pid, command } of records) {
    const isSelf = pid === process.pid;
    const isVsCode = isVisualStudioCodeProcess(command);
    const operation = dogfoodOperationFromCommand(command);
    const referencedIdentities: string[] = [];
    for (const candidate of candidates) {
      if ([candidate.path, candidate.realPath].some((path) => containsPathReference(command, path))) {
        liveIdentities.add(candidate.identity);
        referencedIdentities.push(candidate.identity);
      }
    }
    if (operation === "ambiguous") ambiguousReason = "process command ambiguously identifies multiple dogfood operations";
    else if (operation !== undefined && !isSelf &&
        !(ancestryPids.has(pid) && operation === currentOperation)) {
      ambiguousReason = "another dogfood build or launch process was observed";
    }
    if (isVsCode && referencedIdentities.length === 0) {
      ambiguousReason = "a VS Code process has no attributable snapshot path";
    }
    if (isVsCode || operation !== undefined || referencedIdentities.length > 0) {
      relevantRecords.push(`${pid} ${command}`);
    }
  }
  return {
    liveIdentities,
    ...(ambiguousReason === undefined ? {} : { ambiguousReason }),
    relevantSignature: relevantRecords.sort(compareStrings).join("\n"),
    ancestrySignature: ancestryRows.map(({ pid, ppid, command }) => `${pid} ${ppid} ${command}`).join("\n")
  };
};

const snapshotDirectoryBytes = (path: string, dependencies: DogfoodDependencies): number => {
  const fileSystem = dependencies.fileSystem;
  const walk = (directory: string): number => {
    let bytes = 0;
    for (const entry of fileSystem.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = join(directory, entry.name);
      const stat = fileSystem.lstatSync(entryPath);
      if (stat.isSymbolicLink()) throw new Error(`snapshot contains a symbolic link: ${entryPath}`);
      if (stat.isDirectory()) bytes += walk(entryPath);
      else if (stat.isFile()) bytes += stat.size;
      else throw new Error(`snapshot contains an unsupported directory entry: ${entryPath}`);
    }
    return bytes;
  };
  return walk(path);
};

const assertSnapshotIsContainedDirectory = (
  snapshotPath: string,
  snapshotsRealPath: string,
  expectedRealPath: string,
  dependencies: DogfoodDependencies
): void => {
  const stat = dependencies.fileSystem.lstatSync(snapshotPath);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("snapshot candidate is not a real directory");
  const realPath = dependencies.fileSystem.realpathSync(snapshotPath);
  if (realPath !== expectedRealPath || dirname(realPath) !== snapshotsRealPath) {
    throw new Error("snapshot candidate escaped or changed its selected snapshots directory");
  }
};

const logGarbageCollection = (dependencies: DogfoodDependencies, message: string): void => {
  try {
    dependencies.print(message);
  } catch {
    // Best-effort maintenance diagnostics must not change build success.
  }
};

const collectDogfoodSnapshots = (
  root: string,
  selectedIdentity: string,
  dependencies: DogfoodDependencies,
  priorSelectionWasInvalid = false
): void => {
  let keptCount = 0;
  let deletedCount = 0;
  let reclaimedBytes = 0;
  try {
    const fileSystem = dependencies.fileSystem;
    const rootRealPath = fileSystem.realpathSync(root);
    const snapshotsPath = join(root, "snapshots");
    const snapshotsStat = fileSystem.lstatSync(snapshotsPath);
    if (snapshotsStat.isSymbolicLink() || !snapshotsStat.isDirectory()) {
      throw new Error("snapshots is not a real directory under the selected root");
    }
    const snapshotsRealPath = fileSystem.realpathSync(snapshotsPath);
    if (dirname(snapshotsRealPath) !== rootRealPath) {
      throw new Error("snapshots resolves outside the selected root");
    }

    const candidates: SnapshotGarbageCandidate[] = [];
    const entries = fileSystem.readdirSync(snapshotsPath, { withFileTypes: true });
    keptCount = entries.length;
    if (dependencies.platform !== "darwin") {
      throw new Error(`automatic collection is supported only on macOS (current platform: ${dependencies.platform})`);
    }
    if (priorSelectionWasInvalid) throw new Error("current.json was invalid before the successful selection");
    for (const entry of entries) {
      const candidatePath = join(snapshotsPath, entry.name);
      if (entry.name.startsWith(".tmp-")) throw new Error(`incomplete temporary snapshot blocks collection: ${entry.name}`);
      const lstat = fileSystem.lstatSync(candidatePath);
      if (entry.isSymbolicLink() || lstat.isSymbolicLink() || !entry.isDirectory() || !lstat.isDirectory()) {
        throw new Error(`unsafe snapshots entry blocks collection: ${entry.name}`);
      }
      const realPath = fileSystem.realpathSync(candidatePath);
      if (dirname(realPath) !== snapshotsRealPath) throw new Error(`snapshot resolves outside snapshots/: ${entry.name}`);
      const metadata = validateSnapshot(candidatePath, { fileSystem });
      if (metadata.identity !== entry.name) throw new Error(`snapshot identity does not match directory entry: ${entry.name}`);
      const stat = fileSystem.statSync(candidatePath);
      if (!Number.isFinite(stat.birthtimeMs) || stat.birthtimeMs <= 0) {
        throw new Error(`snapshot birthtime is unavailable or invalid: ${entry.name}`);
      }
      candidates.push({
        identity: metadata.identity,
        path: candidatePath,
        realPath,
        birthtimeMs: stat.birthtimeMs,
        platform: metadata.platform,
        architecture: metadata.architecture
      });
    }
    if (candidates.length === 0) throw new Error("no validated snapshots were found");
    keptCount = candidates.length;

    const currentIdentity = currentIdentityForGarbageCollection(root, dependencies);
    if (currentIdentity !== selectedIdentity) throw new Error("current.json does not select the successfully built snapshot");
    if (!candidates.some((candidate) => candidate.identity === currentIdentity)) {
      throw new Error("current.json points to a missing or unvalidated snapshot");
    }

    const initialEvidence = inspectProcessEvidence(dependencies.readProcessList(), candidates, "build");
    if (initialEvidence.ambiguousReason !== undefined) throw new Error(initialEvidence.ambiguousReason);

    const newestFirst = [...candidates].sort((left, right) =>
      left.birthtimeMs === right.birthtimeMs ? 0 : left.birthtimeMs > right.birthtimeMs ? -1 : 1
    );
    if (newestFirst.length > 3 && newestFirst[2]?.birthtimeMs === newestFirst[3]?.birthtimeMs) {
      throw new Error("snapshot birthtimes tie at the three-generation retention boundary");
    }

    const retainedIdentities = new Set(newestFirst.slice(0, 3).map((candidate) => candidate.identity));
    retainedIdentities.add(currentIdentity);
    for (const candidate of candidates) {
      if (initialEvidence.liveIdentities.has(candidate.identity) ||
          candidate.platform !== dependencies.platform || candidate.architecture !== dependencies.architecture) {
        retainedIdentities.add(candidate.identity);
      }
    }

    const deletionCandidates = newestFirst
      .filter((candidate) => !retainedIdentities.has(candidate.identity))
      .sort((left, right) => left.birthtimeMs === right.birthtimeMs ? 0 : left.birthtimeMs < right.birthtimeMs ? -1 : 1);

    for (const candidate of deletionCandidates) {
      let removalAttempted = false;
      try {
        const observedEvidence = inspectProcessEvidence(dependencies.readProcessList(), candidates, "build");
        if (observedEvidence.ambiguousReason !== undefined) throw new Error(observedEvidence.ambiguousReason);
        if (observedEvidence.relevantSignature !== initialEvidence.relevantSignature) {
          throw new Error("relevant process evidence changed during collection");
        }
        if (observedEvidence.ancestrySignature !== initialEvidence.ancestrySignature) {
          throw new Error("current process ancestry changed during collection");
        }
        if (observedEvidence.liveIdentities.has(candidate.identity)) {
          throw new Error(`snapshot became live during collection: ${candidate.identity}`);
        }
        const observedCurrentIdentity = currentIdentityForGarbageCollection(root, dependencies);
        if (observedCurrentIdentity !== currentIdentity) throw new Error("current.json changed during collection");
        const selectedCandidate = candidates.find((entry) => entry.identity === observedCurrentIdentity);
        if (selectedCandidate === undefined) throw new Error("current.json points to a missing snapshot during collection");
        assertSnapshotIsContainedDirectory(
          selectedCandidate.path,
          snapshotsRealPath,
          selectedCandidate.realPath,
          dependencies
        );
        validateSnapshot(selectedCandidate.path, { fileSystem, expectedIdentity: observedCurrentIdentity });

        assertSnapshotIsContainedDirectory(candidate.path, snapshotsRealPath, candidate.realPath, dependencies);
        const metadata = validateSnapshot(candidate.path, { fileSystem, expectedIdentity: candidate.identity });
        if (metadata.platform !== candidate.platform || metadata.architecture !== candidate.architecture) {
          throw new Error(`snapshot platform or architecture changed: ${candidate.identity}`);
        }
        if (metadata.platform !== dependencies.platform || metadata.architecture !== dependencies.architecture) {
          throw new Error(`refusing to remove another platform or architecture snapshot: ${candidate.identity}`);
        }
        const observedBirthtime = fileSystem.statSync(candidate.path).birthtimeMs;
        if (!Number.isFinite(observedBirthtime) || observedBirthtime !== candidate.birthtimeMs) {
          throw new Error(`snapshot birthtime changed or became uncertain: ${candidate.identity}`);
        }
        const bytes = snapshotDirectoryBytes(candidate.path, dependencies);
        removalAttempted = true;
        fileSystem.rmSync(candidate.path, { recursive: true, force: false });
        deletedCount += 1;
        reclaimedBytes += bytes;
      } catch (error) {
        const reason = errorMessage(error);
        keptCount = candidates.length - deletedCount;
        const outcome = removalAttempted || deletedCount > 0 ? "partial cleanup" : "skipped";
        logGarbageCollection(dependencies,
          `Dogfood GC ${outcome}: kept=${keptCount} deleted=${deletedCount} approx reclaimed=${reclaimedBytes} bytes; ${reason}`);
        return;
      }
    }

    keptCount = candidates.length - deletedCount;
    logGarbageCollection(dependencies,
      `Dogfood GC: kept=${keptCount} deleted=${deletedCount} approx reclaimed=${reclaimedBytes} bytes`);
  } catch (error) {
    logGarbageCollection(dependencies,
      `Dogfood GC skipped: kept=${keptCount} deleted=${deletedCount} approx reclaimed=${reclaimedBytes} bytes; ${errorMessage(error)}`);
  }
};

const atomicallyWriteCurrentSelection = (
  root: string,
  selection: CurrentSelection,
  dependencies: DogfoodDependencies
): void => {
  const fileSystem = dependencies.fileSystem;
  const currentPath = join(root, CURRENT_SELECTION_FILE);
  const temporaryPath = join(root, `.${CURRENT_SELECTION_FILE}.${dependencies.createTemporaryId()}.tmp`);
  let ownsTemporaryFile = false;
  try {
    const descriptor = fileSystem.openSync(temporaryPath, "wx", 0o600);
    ownsTemporaryFile = true;
    try {
      fileSystem.writeFileSync(descriptor, `${JSON.stringify(selection, null, 2)}\n`, "utf8");
    } finally {
      fileSystem.closeSync(descriptor);
    }
    fileSystem.renameSync(temporaryPath, currentPath);
    ownsTemporaryFile = false;
  } catch (error) {
    if (ownsTemporaryFile) {
      try {
        fileSystem.unlinkSync(temporaryPath);
      } catch {
        // Keep the original publication failure; this is the unique file created above.
      }
    }
    throw new Error(`Could not atomically update ${currentPath}: ${errorMessage(error)}`, { cause: error });
  }
};

const cleanupTemporarySnapshot = (path: string, dependencies: DogfoodDependencies): void => {
  if (!pathExists(dependencies.fileSystem, path)) return;
  const stat = dependencies.fileSystem.lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Refusing to remove unexpected temporary snapshot state: ${path}`);
  dependencies.fileSystem.rmSync(path, { recursive: true, force: false });
};

export const buildDogfood = (
  argv: readonly string[],
  dependencyOverrides: DogfoodDependencyOverrides = {}
): SnapshotMetadata => {
  const parsed = parseBuildArguments(argv);
  const dependencies = withDependencies(dependencyOverrides);
  const root = resolveDogfoodRoot(parsed.root, dependencies);
  const effectiveRepositoryPath = resolve(dependencyOverrides.repositoryPath ?? sourceRepositoryRoot);
  const gitSha = assertSourcePreconditions(effectiveRepositoryPath, dependencies, parsed.testedHead);
  const identity = createSnapshotIdentity(gitSha, dependencies.platform, dependencies.architecture);
  const snapshotsDirectory = join(root, "snapshots");
  const snapshotPath = join(snapshotsDirectory, identity);
  dependencies.fileSystem.mkdirSync(snapshotsDirectory, { recursive: true });

  if (pathExists(dependencies.fileSystem, snapshotPath)) {
    const metadata = validateSnapshot(snapshotPath, {
      fileSystem: dependencies.fileSystem,
      platform: dependencies.platform,
      architecture: dependencies.architecture,
      expectedIdentity: identity
    });
    const currentPath = join(root, CURRENT_SELECTION_FILE);
    const priorCurrentSelectionExists = pathExists(dependencies.fileSystem, currentPath);
    const selectedIdentity = readCurrentIdentityIfValid(root, dependencies.fileSystem);
    const priorSelectionWasInvalid = priorCurrentSelectionExists && selectedIdentity === undefined;
    assertSourceUnchanged(effectiveRepositoryPath, gitSha, dependencies, "select");
    if (selectedIdentity !== identity) {
      atomicallyWriteCurrentSelection(root, makeCurrentSelection(identity), dependencies);
    }
    collectDogfoodSnapshots(root, identity, dependencies, priorSelectionWasInvalid);
    return metadata;
  }

  let temporarySnapshotPath: string | undefined;
  let snapshotPublished = false;
  try {
    dependencies.buildVscode(effectiveRepositoryPath);
    dependencies.buildEvaluator(effectiveRepositoryPath);

    temporarySnapshotPath = dependencies.fileSystem.mkdtempSync(join(snapshotsDirectory, `.tmp-${identity}-`));
    const files = copyRuntimeFiles(effectiveRepositoryPath, temporarySnapshotPath, dependencies.platform, dependencies.architecture, dependencies.fileSystem);
    const metadata = makeMetadata(identity, gitSha, dependencies.platform, dependencies.architecture, files);
    dependencies.fileSystem.writeFileSync(
      join(temporarySnapshotPath, SNAPSHOT_METADATA_FILE),
      `${JSON.stringify(metadata, null, 2)}\n`,
      "utf8"
    );
    validateSnapshot(temporarySnapshotPath, {
      fileSystem: dependencies.fileSystem,
      platform: dependencies.platform,
      architecture: dependencies.architecture,
      expectedIdentity: identity,
      allowTemporaryDirectory: true
    });

    if (pathExists(dependencies.fileSystem, snapshotPath)) {
      throw new Error(`Snapshot identity appeared during build; refusing to overwrite it: ${snapshotPath}`);
    }
    assertSourceUnchanged(effectiveRepositoryPath, gitSha, dependencies, "publish");
    dependencies.fileSystem.renameSync(temporarySnapshotPath, snapshotPath);
    temporarySnapshotPath = undefined;
    snapshotPublished = true;

    const publishedMetadata = validateSnapshot(snapshotPath, {
      fileSystem: dependencies.fileSystem,
      platform: dependencies.platform,
      architecture: dependencies.architecture,
      expectedIdentity: identity
    });
    const currentPath = join(root, CURRENT_SELECTION_FILE);
    const priorCurrentSelectionExists = pathExists(dependencies.fileSystem, currentPath);
    const selectedIdentity = readCurrentIdentityIfValid(root, dependencies.fileSystem);
    const priorSelectionWasInvalid = priorCurrentSelectionExists && selectedIdentity === undefined;
    assertSourceUnchanged(effectiveRepositoryPath, gitSha, dependencies, "select");
    if (selectedIdentity !== identity) {
      atomicallyWriteCurrentSelection(root, makeCurrentSelection(identity), dependencies);
    }
    collectDogfoodSnapshots(root, identity, dependencies, priorSelectionWasInvalid);
    return publishedMetadata;
  } catch (error) {
    if (temporarySnapshotPath !== undefined) {
      try {
        cleanupTemporarySnapshot(temporarySnapshotPath, dependencies);
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          `${errorMessage(error)}; temporary snapshot cleanup also failed: ${errorMessage(cleanupError)}`,
          { cause: cleanupError }
        );
      }
    }
    if (snapshotPublished) {
      throw new Error(`${errorMessage(error)}; the new immutable snapshot remains unselected at ${snapshotPath}`, { cause: error });
    }
    throw error;
  }
};

const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);

const isExecutableRegularFile = (fileSystem: DogfoodFileSystem, path: string): boolean => {
  try {
    const stat = fileSystem.lstatSync(path);
    return !stat.isSymbolicLink() && stat.isFile() && (stat.mode & 0o111) !== 0;
  } catch {
    return false;
  }
};

export const validateMacApplication = async (
  appPath: string,
  dependencies: Pick<DogfoodDependencies, "fileSystem" | "executeFile">
): Promise<ValidatedMacApplication> => {
  let appStat: fs.Stats;
  try {
    appStat = dependencies.fileSystem.lstatSync(appPath);
  } catch (error) {
    throw new Error(`Visual Studio Code app bundle is missing or unreadable at ${appPath}: ${errorMessage(error)}`, { cause: error });
  }
  if (appStat.isSymbolicLink() || !appStat.isDirectory()) {
    throw new Error(`Expected a real Visual Studio Code app bundle at ${appPath}`);
  }

  try {
    await dependencies.executeFile("/usr/bin/codesign", ["--verify", "--deep", "--strict", appPath]);
  } catch (error) {
    throw new Error(`Could not verify the Visual Studio Code app signature: ${errorMessage(error)}`, { cause: error });
  }

  let signatureDetails: { stdout: string; stderr: string };
  try {
    signatureDetails = await dependencies.executeFile("/usr/bin/codesign", ["-dv", "--verbose=4", appPath]);
  } catch (error) {
    throw new Error(`Could not read the Visual Studio Code app signature details: ${errorMessage(error)}`, { cause: error });
  }
  const signatureOutput = `${signatureDetails.stdout}\n${signatureDetails.stderr}`;
  const teamIdentifiers = [...signatureOutput.matchAll(/^TeamIdentifier=(.*)$/gm)].map((match) => match[1]?.trim() ?? "");
  if (teamIdentifiers.length !== 1 || teamIdentifiers[0] !== "UBF8T346G9") {
    throw new Error(`Visual Studio Code app must have TeamIdentifier=UBF8T346G9; found ${teamIdentifiers.join(", ") || "none"}`);
  }

  let executableName: string;
  try {
    const info = await dependencies.executeFile("/usr/libexec/PlistBuddy", [
      "-c",
      "Print :CFBundleExecutable",
      join(appPath, "Contents", "Info.plist")
    ]);
    executableName = info.stdout.trim();
  } catch (error) {
    throw new Error(`Could not read CFBundleExecutable from the Visual Studio Code app: ${errorMessage(error)}`, { cause: error });
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(executableName) || executableName === "." || executableName === ".." || basename(executableName) !== executableName) {
    throw new Error(`Visual Studio Code app has an unsafe CFBundleExecutable name: ${executableName || "<empty>"}`);
  }

  const executablePath = join(appPath, "Contents", "MacOS", executableName);
  if (!isExecutableRegularFile(dependencies.fileSystem, executablePath)) {
    throw new Error(`Visual Studio Code app executable is missing or invalid: ${executablePath}`);
  }
  const realAppPath = String(dependencies.fileSystem.realpathSync(appPath));
  const realExecutablePath = String(dependencies.fileSystem.realpathSync(executablePath));
  if (relative(realAppPath, realExecutablePath) !== join("Contents", "MacOS", executableName)) {
    throw new Error(`Visual Studio Code app executable resolves outside Contents/MacOS: ${executablePath}`);
  }
  const cliPath = join(appPath, "Contents", "Resources", "app", "bin", "code");
  if (!isExecutableRegularFile(dependencies.fileSystem, cliPath)) {
    throw new Error(`Visual Studio Code app CLI is missing or invalid: ${cliPath}`);
  }
  const realCliPath = String(dependencies.fileSystem.realpathSync(cliPath));
  if (relative(realAppPath, realCliPath) !== join("Contents", "Resources", "app", "bin", "code")) {
    throw new Error(`Visual Studio Code app CLI resolves outside the signed bundle: ${cliPath}`);
  }
  return { executablePath, cliPath };
};

const defaultVisualStudioCodeAppPath = "/Applications/Visual Studio Code.app";

const assertExternalAbsoluteTarget = (
  target: string | undefined,
  repositoryPath: string,
  fileSystem: DogfoodFileSystem
): string => {
  if (target === undefined || !isAbsolute(target)) {
    throw new Error("Isolated dogfood:launch requires an absolute external fixture or workspace target");
  }
  let realTarget: string;
  let realRepository: string;
  try {
    realTarget = String(fileSystem.realpathSync(target));
    realRepository = String(fileSystem.realpathSync(repositoryPath));
  } catch (error) {
    throw new Error(`Could not resolve the isolated fixture or source checkout: ${errorMessage(error)}`, { cause: error });
  }
  const targetRelativeToRepository = relative(realRepository, realTarget);
  const insideRepository = targetRelativeToRepository === "" ||
    (targetRelativeToRepository !== ".." && !targetRelativeToRepository.startsWith(`..${sep}`) && !isAbsolute(targetRelativeToRepository));
  if (insideRepository) throw new Error(`Isolated Human E2E fixture must be outside the source checkout: ${target}`);
  return resolve(target);
};

const currentUserId = (): number | undefined =>
  typeof process.getuid === "function" ? process.getuid() : undefined;

const validateSessionParent = (dependencies: DogfoodDependencies): string => {
  const fileSystem = dependencies.fileSystem;
  let parentStat: fs.Stats;
  try {
    parentStat = fileSystem.lstatSync(isolatedSessionParentPath);
  } catch (error) {
    throw new Error(`Could not inspect ${isolatedSessionParentPath}: ${errorMessage(error)}`, { cause: error });
  }
  if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
    throw new Error(`${isolatedSessionParentPath} must be a real directory, not a symlink`);
  }
  const uid = currentUserId();
  if (uid !== undefined && parentStat.uid !== 0 && parentStat.uid !== uid) {
    throw new Error(`${isolatedSessionParentPath} must be owned by root or the current user`);
  }
  const parentMode = parentStat.mode & 0o7777;
  if ((parentMode & 0o022) !== 0 && (parentMode & 0o1000) === 0) {
    throw new Error(`${isolatedSessionParentPath} is group- or world-writable without the sticky bit`);
  }
  let realParentPath: string;
  try {
    realParentPath = String(fileSystem.realpathSync(isolatedSessionParentPath));
  } catch (error) {
    throw new Error(`Could not resolve ${isolatedSessionParentPath}: ${errorMessage(error)}`, { cause: error });
  }
  if (realParentPath !== isolatedSessionParentPath) {
    throw new Error(`${isolatedSessionParentPath} resolves to ${realParentPath}; a direct real parent is required`);
  }
  return realParentPath;
};

const validateSessionDirectory = (
  directoryPath: string,
  label: string,
  expectedParent: string,
  dependencies: DogfoodDependencies,
  expectedMode?: number,
  requirePrivate = false
): string => {
  const fileSystem = dependencies.fileSystem;
  const stat = fileSystem.lstatSync(directoryPath);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`${label} must be a real directory, not a symlink: ${directoryPath}`);
  }
  const uid = currentUserId();
  if (uid !== undefined && stat.uid !== uid) {
    throw new Error(`${label} must be owned by the current user: ${directoryPath}`);
  }
  if (requirePrivate && (stat.mode & 0o077) !== 0) {
    throw new Error(`${label} is not private before setup continues: ${directoryPath}`);
  }
  const realPath = String(fileSystem.realpathSync(directoryPath));
  if (realPath !== posix.resolve(directoryPath) || posix.dirname(realPath) !== expectedParent) {
    throw new Error(`${label} resolves outside its expected parent: ${directoryPath} -> ${realPath}`);
  }
  const confirmedStat = fileSystem.lstatSync(directoryPath);
  if (confirmedStat.isSymbolicLink() || !confirmedStat.isDirectory() ||
      confirmedStat.dev !== stat.dev || confirmedStat.ino !== stat.ino) {
    throw new Error(`${label} changed while it was being validated: ${directoryPath}`);
  }
  if (expectedMode !== undefined && (confirmedStat.mode & 0o7777) !== expectedMode) {
    throw new Error(`${label} must have mode ${expectedMode.toString(8)}: ${directoryPath}`);
  }
  return realPath;
};

const assertMacOSIpcPathBudget = (
  label: string,
  lexicalDirectory: string,
  resolvedDirectory: string,
  socketSuffix: string
): void => {
  for (const [kind, directory] of [["lexical", lexicalDirectory], ["resolved", resolvedDirectory]] as const) {
    const socketPath = posix.resolve(directory, socketSuffix);
    const byteLength = Buffer.byteLength(socketPath, "utf8");
    if (byteLength > macOSIpcSocketPathByteLimit) {
      throw new Error(
        `${label} socket path exceeds the macOS ${macOSIpcSocketPathByteLimit}-byte limit ` +
        `(${kind} path is ${byteLength} bytes): ${socketPath}`
      );
    }
  }
};

const createIsolatedProfile = (
  dependencies: DogfoodDependencies
): { isolatedRoot: string; userDataPath: string; extensionsPath: string; temporaryPath: string } => {
  const fileSystem = dependencies.fileSystem;
  let realParentPath: string;
  try {
    realParentPath = validateSessionParent(dependencies);
  } catch (error) {
    throw new Error(
      `Could not provision a safe short macOS session under ${isolatedSessionParentPath}; ` +
      `verify that the parent is a real writable temporary directory with safe permissions. ${errorMessage(error)}`,
      { cause: error }
    );
  }

  let isolatedRoot: string;
  try {
    isolatedRoot = fileSystem.mkdtempSync(posix.join(isolatedSessionParentPath, "nui-"));
  } catch (error) {
    throw new Error(
      `Could not allocate a short macOS session under ${isolatedSessionParentPath}; ` +
      `verify that the directory is writable and retry. ${errorMessage(error)}`,
      { cause: error }
    );
  }
  dependencies.print(`Isolated root: ${isolatedRoot}`);

  try {
    if (!posix.isAbsolute(isolatedRoot) || posix.dirname(posix.resolve(isolatedRoot)) !== realParentPath || !basename(isolatedRoot).startsWith("nui-")) {
      throw new Error(`The allocated session is not a direct nui-* child of ${realParentPath}: ${isolatedRoot}`);
    }
    validateSessionDirectory(isolatedRoot, "Isolated session directory", realParentPath, dependencies, undefined, true);
    fileSystem.chmodSync(isolatedRoot, 0o700);
    validateSessionDirectory(isolatedRoot, "Isolated session directory", realParentPath, dependencies, 0o700);

    const userDataPath = posix.join(isolatedRoot, "u");
    const extensionsPath = posix.join(isolatedRoot, "e");
    const temporaryPath = posix.join(isolatedRoot, "t");
    const userSettingsPath = posix.join(userDataPath, "User");
    const childDirectories = [userDataPath, extensionsPath, temporaryPath, userSettingsPath];
    for (const childPath of childDirectories) {
      fileSystem.mkdirSync(childPath, { mode: 0o700 });
      const parentPath = posix.dirname(childPath) === isolatedRoot ? isolatedRoot : userDataPath;
      const expectedParent = parentPath === isolatedRoot ? isolatedRoot : String(fileSystem.realpathSync(userDataPath));
      validateSessionDirectory(childPath, "Isolated profile directory", expectedParent, dependencies, undefined, true);
      fileSystem.chmodSync(childPath, 0o700);
      validateSessionDirectory(childPath, "Isolated profile directory", expectedParent, dependencies, 0o700);
    }

    const realUserDataPath = String(fileSystem.realpathSync(userDataPath));
    const realTemporaryPath = String(fileSystem.realpathSync(temporaryPath));
    assertMacOSIpcPathBudget("VS Code main-process", userDataPath, realUserDataPath, representativeMainIpcSocketSuffix);
    assertMacOSIpcPathBudget("VS Code temporary", temporaryPath, realTemporaryPath, representativeTemporaryIpcSocketSuffix);

    fileSystem.writeFileSync(posix.join(userSettingsPath, "settings.json"), `${JSON.stringify({
      "editor.wordBasedSuggestions": "off",
      "editor.inlineSuggest.enabled": false,
      "editor.quickSuggestions": false,
      "editor.snippetSuggestions": "none"
    }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    return { isolatedRoot, userDataPath, extensionsPath, temporaryPath };
  } catch (error) {
    throw new Error(
      `Could not safely prepare the isolated macOS profile at ${isolatedRoot}; ` +
      `the profile is retained at ${isolatedRoot}. ${errorMessage(error)}`,
      { cause: error }
    );
  }
};

const installJapaneseLanguagePack = async (
  application: ValidatedMacApplication,
  profile: { userDataPath: string; extensionsPath: string },
  environment: NodeJS.ProcessEnv,
  dependencies: DogfoodDependencies
): Promise<void> => {
  const profileArguments = [
    `--user-data-dir=${profile.userDataPath}`,
    `--extensions-dir=${profile.extensionsPath}`
  ];
  try {
    await dependencies.executeFile(application.cliPath, [
      ...profileArguments,
      "--install-extension",
      japaneseLanguagePackId
    ], { env: environment });
  } catch (error) {
    throw new Error(`Could not install the Japanese VS Code language pack in the isolated profile: ${errorMessage(error)}`, { cause: error });
  }
  let installedExtensions: string;
  try {
    const result = await dependencies.executeFile(application.cliPath, [
      ...profileArguments,
      "--list-extensions",
      "--show-versions"
    ], { env: environment });
    installedExtensions = result.stdout;
  } catch (error) {
    throw new Error(`Could not verify the Japanese VS Code language pack in the isolated profile: ${errorMessage(error)}`, { cause: error });
  }
  const hasLanguagePack = installedExtensions.split(/\r?\n/).some((line) =>
    line.trim().split("@", 1)[0]?.toLowerCase() === japaneseLanguagePackId.toLowerCase()
  );
  if (!hasLanguagePack) throw new Error("Japanese VS Code language pack is missing from the isolated profile after installation");
};

type JapaneseLanguagePackMetadataState =
  | { kind: "absent" }
  | { kind: "valid" }
  | { kind: "invalid"; reason: string };

const isStrictlyInsideDirectory = (directoryPath: string, candidatePath: string): boolean => {
  const pathFromDirectory = posix.relative(directoryPath, candidatePath);
  return pathFromDirectory !== "" && pathFromDirectory !== ".." &&
    !pathFromDirectory.startsWith(`..${posix.sep}`) && !posix.isAbsolute(pathFromDirectory);
};

const inspectJapaneseLanguagePackMetadata = (
  profile: { userDataPath: string; extensionsPath: string },
  fileSystem: DogfoodFileSystem
): JapaneseLanguagePackMetadataState => {
  const metadataPath = posix.join(profile.userDataPath, "languagepacks.json");
  let metadataStat: fs.Stats;
  try {
    metadataStat = fileSystem.lstatSync(metadataPath);
  } catch (error) {
    if (isMissingPathError(error)) return { kind: "absent" };
    return { kind: "invalid", reason: `Could not inspect ${metadataPath}: ${errorMessage(error)}` };
  }
  if (metadataStat.isSymbolicLink() || !metadataStat.isFile()) {
    return { kind: "invalid", reason: `${metadataPath} is not a regular file` };
  }

  let metadata: unknown;
  try {
    metadata = JSON.parse(fileSystem.readFileSync(metadataPath, "utf8")) as unknown;
  } catch (error) {
    return { kind: "invalid", reason: `Could not parse ${metadataPath}: ${errorMessage(error)}` };
  }
  if (!isRecord(metadata) || !isRecord(metadata.ja)) {
    return { kind: "invalid", reason: `${metadataPath} has no valid Japanese locale entry` };
  }

  const japaneseEntry = metadata.ja;
  if (typeof japaneseEntry.hash !== "string" || japaneseEntry.hash.trim() === "") {
    return { kind: "invalid", reason: `${metadataPath} Japanese locale entry has no nonempty hash` };
  }
  const identifiesInstalledJapanesePack = Array.isArray(japaneseEntry.extensions) && japaneseEntry.extensions.some((entry) =>
    isRecord(entry) && isRecord(entry.extensionIdentifier) &&
    typeof entry.extensionIdentifier.id === "string" &&
    entry.extensionIdentifier.id.toLowerCase() === japaneseLanguagePackId.toLowerCase()
  );
  if (!identifiesInstalledJapanesePack) {
    return { kind: "invalid", reason: `${metadataPath} Japanese locale entry does not identify ${japaneseLanguagePackId}` };
  }
  if (!isRecord(japaneseEntry.translations) || typeof japaneseEntry.translations.vscode !== "string" ||
    !posix.isAbsolute(japaneseEntry.translations.vscode)) {
    return { kind: "invalid", reason: `${metadataPath} Japanese locale entry has no absolute translations.vscode path` };
  }

  const translationPath = japaneseEntry.translations.vscode;
  try {
    const extensionsStat = fileSystem.lstatSync(profile.extensionsPath);
    if (extensionsStat.isSymbolicLink() || !extensionsStat.isDirectory()) {
      return { kind: "invalid", reason: `Isolated extensions path is not a real directory: ${profile.extensionsPath}` };
    }
    const extensionsRealPath = String(fileSystem.realpathSync(profile.extensionsPath));
    const translationRealPath = String(fileSystem.realpathSync(translationPath));
    if (!isStrictlyInsideDirectory(extensionsRealPath, translationRealPath)) {
      return { kind: "invalid", reason: `Japanese translation file resolves outside the isolated extensions directory: ${translationPath}` };
    }
    if (!fileSystem.statSync(translationRealPath).isFile()) {
      return { kind: "invalid", reason: `Japanese translation resource is not a regular file: ${translationPath}` };
    }
  } catch (error) {
    return { kind: "invalid", reason: `Japanese translation resource is missing or unsafe: ${errorMessage(error)}` };
  }

  return { kind: "valid" };
};

const selectedSnapshot = (
  root: string,
  dependencies: DogfoodDependencies,
  testedSha?: string
): { snapshotPath: string; extensionPath: string; evaluatorPath: string; metadata: SnapshotMetadata } => {
  let identity: string;
  if (testedSha !== undefined) {
    identity = createSnapshotIdentity(testedSha, dependencies.platform, dependencies.architecture);
  } else {
    const currentPath = join(root, CURRENT_SELECTION_FILE);
    if (!pathExists(dependencies.fileSystem, currentPath)) {
      throw new Error(`No dogfood snapshot is selected at ${currentPath}; run npm run dogfood:build first`);
    }
    throwIfNotExists(dependencies.fileSystem, currentPath, "current.json selection record");
    identity = currentSelectionFromUnknown(readJson(dependencies.fileSystem, currentPath, "current.json")).identity;
  }
  const snapshotPath = join(root, "snapshots", identity);
  const metadata = validateSnapshot(snapshotPath, {
    fileSystem: dependencies.fileSystem,
    platform: dependencies.platform,
    architecture: dependencies.architecture,
    expectedIdentity: identity
  });
  return {
    snapshotPath: resolve(snapshotPath),
    extensionPath: resolve(snapshotPath, ...metadata.extensionPath.split("/")),
    evaluatorPath: resolve(snapshotPath, ...metadata.evaluatorPath.split("/")),
    metadata
  };
};

type DogfoodHostExit = {
  code: number | null;
  signal: NodeJS.Signals | null;
};

// --new-window can forward to a running Code process. Open Folder then
// inherits that process's original extensionDevelopmentPath, even if the
// new window initially loaded the requested snapshot and evaluator.
const checkMacDogfoodHost = (extensionPath: string, dependencies: DogfoodDependencies): void => {
  const dailyData = resolve(dependencies.homeDirectory(), "Library", "Application Support", "Code");
  let conflict: ProcessListRow | undefined;
  try {
    const processes = parseProcessList(dependencies.readMacExecutables());
    conflict = processes.find(({ pid, command }) => {
      if (!/\/Visual Studio Code\.app\/Contents\/MacOS\/(?:Code|Electron)$/.test(command)) return false;
      const args = dependencies.readMacArguments(pid);
      const extensions: string[] = [];
      let userData: string | undefined;
      for (let i = 0; i < args.length && args[i] !== "--"; i++) {
        const flag = args[i].split("=", 1)[0];
        if (flag !== "--user-data-dir" && flag !== "--extensionDevelopmentPath") continue;
        const value = args[i] === flag ? args[++i] : args[i].slice(flag.length + 1);
        if (!value || value.startsWith("--")) throw new Error(`Missing value for ${flag}`);
        if (flag === "--user-data-dir") userData = value;
        else extensions.push(value);
      }
      if (userData && isAbsolute(userData) && resolve(userData) !== dailyData) return false;
      return extensions.some((path) => !isAbsolute(path) || resolve(path) !== extensionPath);
    });
  } catch (error) {
    throw new Error(`VS Code の起動状態を確認できないため起動を中止しました: ${errorMessage(error)}`, { cause: error });
  }
  if (conflict) {
    throw new Error(
      `異なる拡張機能パスで起動した VS Code (PID ${conflict.pid}) が残っています。` +
      "フォルダーを開き直すと別の版に切り替わるため、起動を中止しました。" +
      "作業を保存し、VS Code を ⌘Q で完全に終了してから npm run dogfood:launch を再実行してください。"
    );
  }
};

const launchDogfoodHost = (
  command: string,
  args: string[],
  environment: NodeJS.ProcessEnv,
  dependencies: DogfoodDependencies
): Promise<DogfoodHostExit> => {
  const child = dependencies.spawn(command, args, { env: environment, stdio: "inherit" });
  return new Promise<DogfoodHostExit>((resolveExit, rejectExit) => {
    child.once("error", (error) => rejectExit(new Error(`Could not launch VS Code: ${errorMessage(error)}`, { cause: error })));
    child.once("exit", (code, signal) => resolveExit({ code, signal: signal ?? null }));
  });
};

export const launchDogfood = async (
  argv: readonly string[],
  dependencyOverrides: DogfoodDependencyOverrides = {}
): Promise<number> => {
  const parsed = parseLaunchArguments(argv);
  const dependencies = withDependencies(dependencyOverrides);
  if (parsed.isolated && dependencies.platform !== "darwin") {
    throw new Error(`Isolated dogfood:launch requires macOS; current platform is ${dependencies.platform}`);
  }
  const root = resolveDogfoodRoot(parsed.root, dependencies);
  const selected = selectedSnapshot(root, dependencies, parsed.testedSha);
  if (!parsed.isolated && dependencies.platform === "darwin") checkMacDogfoodHost(selected.extensionPath, dependencies);
  let target = parsed.target;
  let application: ValidatedMacApplication | undefined;
  let profile: { isolatedRoot: string; userDataPath: string; extensionsPath: string; temporaryPath: string } | undefined;
  if (parsed.isolated) {
    target = assertExternalAbsoluteTarget(target, resolve(dependencyOverrides.repositoryPath ?? sourceRepositoryRoot), dependencies.fileSystem);
    application = dependencies.validateMacApplication
      ? await dependencies.validateMacApplication(defaultVisualStudioCodeAppPath)
      : await validateMacApplication(defaultVisualStudioCodeAppPath, dependencies);
    profile = createIsolatedProfile(dependencies);
  }

  const childEnvironment = profile === undefined
    ? { ...dependencies.environment }
    : createIsolatedChildEnvironment(dependencies.environment, profile.temporaryPath);
  const environment: NodeJS.ProcessEnv = {
    ...childEnvironment,
    NUINUICAD_RUST_EVALUATION_BINARY: selected.evaluatorPath
  };
  const command = parsed.isolated
    ? application?.executablePath
    : dependencies.environment.NUINUICAD_VSCODE_CLI ?? "code";
  const args = ["--new-window", `--extensionDevelopmentPath=${selected.extensionPath}`];
  if (profile !== undefined) {
    args.push(
      `--user-data-dir=${profile.userDataPath}`,
      `--extensions-dir=${profile.extensionsPath}`,
      "--skip-welcome",
      "--skip-release-notes",
      "--disable-workspace-trust"
    );
    if (parsed.locale === "ja") args.push("--locale=ja");
  }
  if (target !== undefined) args.push(target);

  try {
    if (command === undefined) throw new Error("Validated Visual Studio Code app executable is missing");
    dependencies.print(`Dogfood SHA: ${selected.metadata.gitSha}`);
    dependencies.print(`Snapshot: ${selected.snapshotPath}`);
    if (parsed.locale === "ja" && profile !== undefined) {
      if (application === undefined) throw new Error("Validated Visual Studio Code app is missing");
      await installJapaneseLanguagePack(application, profile, environment, dependencies);
      const beforeLaunch = inspectJapaneseLanguagePackMetadata(profile, dependencies.fileSystem);
      if (beforeLaunch.kind === "invalid") {
        throw new Error(`Japanese language-pack metadata is invalid or unsafe; refusing to launch: ${beforeLaunch.reason}`);
      }
      if (beforeLaunch.kind === "absent") {
        dependencies.print(
          "Japanese locale preparation only: the first Extension Development Host may display English. Close only that preparation window; the launcher will continue after it exits."
        );
        const preparationExit = await launchDogfoodHost(command, args, environment, dependencies);
        if (preparationExit.signal !== null || preparationExit.code !== 0) {
          const outcome = preparationExit.signal !== null
            ? `signal ${preparationExit.signal}`
            : `exit code ${preparationExit.code ?? "unknown"}`;
          throw new Error(`Japanese locale preparation window did not exit successfully (${outcome}); the final Japanese host was not launched.`);
        }

        const afterPreparation = inspectJapaneseLanguagePackMetadata(profile, dependencies.fileSystem);
        if (afterPreparation.kind !== "valid") {
          const reason = afterPreparation.kind === "absent"
            ? `languagepacks.json was not created at ${posix.join(profile.userDataPath, "languagepacks.json")}`
            : afterPreparation.reason;
          throw new Error(
            `Japanese locale setup did not produce safe language-pack metadata after the preparation window closed: ${reason}. ` +
            `Verify the retained isolated profile before trying again.`
          );
        }

        if (parsed.testedSha === undefined) throw new Error("Japanese isolated launch requires an exact tested SHA");
        const revalidated = selectedSnapshot(root, dependencies, parsed.testedSha);
        if (revalidated.snapshotPath !== selected.snapshotPath || revalidated.metadata.identity !== selected.metadata.identity) {
          throw new Error("The exact selected dogfood snapshot changed during Japanese locale preparation; refusing to relaunch.");
        }
      }
    }

    const finalExit = await launchDogfoodHost(command, args, environment, dependencies);
    return finalExit.code ?? 1;
  } catch (error) {
    if (profile !== undefined && !errorMessage(error).includes(profile.isolatedRoot)) {
      throw new Error(`${errorMessage(error)} The isolated profile is retained at ${profile.isolatedRoot}.`, { cause: error });
    }
    throw error;
  }
};

export const getDogfoodRepositoryRoot = (): string => sourceRepositoryRoot;
