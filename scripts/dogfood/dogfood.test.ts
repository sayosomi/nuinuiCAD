import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildDogfood,
  createSnapshotIdentity,
  defaultDogfoodRoot,
  launchDogfood,
  parseBuildArguments,
  parseLaunchArguments,
  resolveDogfoodRoot,
  validateMacApplication as validateMacAppBundle,
  validateSnapshot,
  type DogfoodDependencies,
  type DogfoodDependencyOverrides,
  type DogfoodExecFileOptions,
  type DogfoodFileSystem,
  type DogfoodSpawnOptions,
  type ValidatedMacApplication
} from "./dogfood";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const createdDirectories: string[] = [];
const virtualSessionMappings = new Map<string, string>();
const shortSessionFileSystems = new WeakSet<object>();
const allocatedSessionRoots: string[] = [];

afterEach(() => {
  for (const directory of createdDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
  virtualSessionMappings.clear();
  allocatedSessionRoots.length = 0;
});

type BuildContext = {
  parent: string;
  repositoryPath: string;
  dogfoodRoot: string;
  events: string[];
};

type GitState = {
  branch?: string;
  status?: string;
  headSha?: string;
  originMainSha?: string;
  statusCalls?: number;
};

const temporaryDirectory = (): string => {
  const directory = fs.mkdtempSync(join(tmpdir(), "nuinuicad-dogfood-test-"));
  createdDirectories.push(directory);
  return directory;
};

const resolveTestSessionPath = (path: string): string => {
  const normalizedPath = path.replaceAll("\\", "/");
  const mappings = [...virtualSessionMappings.entries()].sort(([left], [right]) => right.length - left.length);
  for (const [virtualPath, actualPath] of mappings) {
    if (normalizedPath === virtualPath || normalizedPath.startsWith(`${virtualPath}/`)) {
      return join(actualPath, normalizedPath.slice(virtualPath.length + 1));
    }
  }
  return path;
};

type ShortSessionFileSystemHooks = {
  parentStat?: (stat: fs.Stats) => fs.Stats;
  sessionStat?: (path: string, stat: fs.Stats) => fs.Stats;
  virtualSessionName?: string;
};

const createShortSessionTestFileSystem = (
  context: BuildContext,
  underlying: DogfoodFileSystem = fs as unknown as DogfoodFileSystem,
  hooks: ShortSessionFileSystemHooks = {}
): DogfoodFileSystem => {
  const virtualParent = "/private/tmp";
  const actualParentPath = join(context.parent, "short-session-parent");
  fs.mkdirSync(actualParentPath, { recursive: true, mode: 0o700 });
  const actualParent = fs.realpathSync(actualParentPath);
  const mapPath = (path: string): string => {
    const normalizedPath = path.replaceAll("\\", "/");
    const mappings = [...virtualSessionMappings.entries()].sort(([left], [right]) => right.length - left.length);
    for (const [virtualPath, actualPath] of mappings) {
      if (normalizedPath === virtualPath || normalizedPath.startsWith(`${virtualPath}/`)) {
        return join(actualPath, normalizedPath.slice(virtualPath.length + 1));
      }
    }
    if (normalizedPath === virtualParent) return actualParent;
    if (normalizedPath.startsWith(`${virtualParent}/`)) return join(actualParent, normalizedPath.slice(virtualParent.length + 1));
    return path;
  };
  const unmapPath = (path: string): string => {
    const normalizedPath = path.replaceAll("\\", "/");
    const mappings = [...virtualSessionMappings.entries()].sort(([, left], [, right]) => right.length - left.length);
    for (const [virtualPath, actualPath] of mappings) {
      const normalizedActualPath = actualPath.replaceAll("\\", "/");
      if (normalizedPath === normalizedActualPath || normalizedPath.startsWith(`${normalizedActualPath}/`)) {
        const suffix = normalizedPath.slice(normalizedActualPath.length).replace(/^\/+/, "");
        return suffix === "" ? virtualPath : posix.join(virtualPath, suffix);
      }
    }
    const pathFromParent = relative(actualParent, path);
    if (pathFromParent === "" || (pathFromParent !== ".." && !pathFromParent.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`))) {
      return pathFromParent === "" ? virtualParent : posix.join(virtualParent, pathFromParent.replaceAll("\\", "/"));
    }
    return path;
  };

  const fileSystem = new Proxy(underlying, {
    get(target, property) {
      if (property === "mkdtempSync") {
        return (prefix: string): string => {
          if (prefix !== posix.join(virtualParent, "nui-")) {
            throw new Error(`Unexpected isolated session prefix: ${prefix}`);
          }
          const actualPath = target.mkdtempSync(join(actualParent, "nui-"));
          const virtualPath = posix.join(virtualParent, hooks.virtualSessionName ?? basename(actualPath));
          virtualSessionMappings.set(virtualPath, actualPath);
          allocatedSessionRoots.push(virtualPath);
          return virtualPath;
        };
      }
      if (property === "lstatSync") {
        return (path: string): fs.Stats => {
          const actualPath = mapPath(path);
          const stat = target.lstatSync(actualPath);
          const normalizedPath = path.replaceAll("\\", "/");
          if (normalizedPath === virtualParent) return hooks.parentStat?.(stat) ?? stat;
          if (virtualSessionMappings.has(normalizedPath)) return hooks.sessionStat?.(normalizedPath, stat) ?? stat;
          return stat;
        };
      }
      if (property === "realpathSync") {
        return (path: string): string => {
          if (path.replaceAll("\\", "/") === virtualParent) return virtualParent;
          const actualPath = target.realpathSync(mapPath(path));
          return unmapPath(String(actualPath));
        };
      }

      const value = Reflect.get(target, property) as unknown;
      if (typeof value !== "function") return value;
      return (...args: unknown[]): unknown => {
        const pathIndexes = property === "renameSync" || property === "copyFileSync" ? [0, 1] : [0];
        const mappedArgs = args.map((argument, index) =>
          pathIndexes.includes(index) && typeof argument === "string" ? mapPath(argument) : argument
        );
        return value.apply(target, mappedArgs);
      };
    }
  }) as DogfoodFileSystem;
  shortSessionFileSystems.add(fileSystem);
  return fileSystem;
};

type BoundedSubprocessResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  error: Error | undefined;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

const realNpmSubprocessTimeoutMs = 30_000;

const processGroupExists = (processGroupId: number): boolean => {
  try {
    process.kill(-processGroupId, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    if (code === "EPERM") return true;
    throw error;
  }
};

const signalOwnedProcessGroup = (processGroupId: number, signal: NodeJS.Signals): void => {
  try {
    process.kill(-processGroupId, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
};

const waitForProcessGroupExit = async (processGroupId: number, timeoutMs: number): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (processGroupExists(processGroupId)) {
    if (Date.now() >= deadline) return false;
    await new Promise<void>((resolveWait) => setTimeout(resolveWait, 25));
  }
  return true;
};

const stopOwnedProcessGroup = async (processGroupId: number): Promise<void> => {
  if (!processGroupExists(processGroupId)) return;
  signalOwnedProcessGroup(processGroupId, "SIGTERM");
  if (await waitForProcessGroupExit(processGroupId, 1_000)) return;
  signalOwnedProcessGroup(processGroupId, "SIGKILL");
  if (await waitForProcessGroupExit(processGroupId, 5_000)) return;
  throw new Error(`Owned npm subprocess group ${processGroupId} remained alive after SIGTERM and SIGKILL`);
};

const waitForCloseWithin = async <T>(closePromise: Promise<T>, timeoutMs: number): Promise<T | undefined> => {
  let timeoutHandle: NodeJS.Timeout | undefined;
  const outcome = await Promise.race([
    closePromise.then((result) => ({ kind: "closed" as const, result })),
    new Promise<{ kind: "timeout" }>((resolveTimeout) => {
      timeoutHandle = setTimeout(() => resolveTimeout({ kind: "timeout" }), timeoutMs);
    })
  ]);
  if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
  return outcome.kind === "closed" ? outcome.result : undefined;
};

const runBoundedDogfoodNpm = async (
  script: "build" | "launch",
  invalidArgument: string,
  longTemporaryPath: string
): Promise<BoundedSubprocessResult> => {
  const child = spawn("npm", ["run", `dogfood:${script}`, "--", invalidArgument], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      TMPDIR: longTemporaryPath,
      XDG_RUNTIME_DIR: longTemporaryPath
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  let error: Error | undefined;
  child.stdout?.on("data", (chunk: Buffer) => { stdout += String(chunk); });
  child.stderr?.on("data", (chunk: Buffer) => { stderr += String(chunk); });
  child.stdout?.once("error", (streamError) => { error ??= streamError; });
  child.stderr?.once("error", (streamError) => { error ??= streamError; });

  let resolveClose!: (result: { status: number | null; signal: NodeJS.Signals | null }) => void;
  const closed = new Promise<{ status: number | null; signal: NodeJS.Signals | null }>((resolveClosePromise) => {
    resolveClose = resolveClosePromise;
  });
  child.once("error", (spawnError) => { error = spawnError; });
  child.once("close", (status, signal) => resolveClose({ status, signal: signal ?? null }));

  let timeoutHandle: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolveTimeout) => {
    timeoutHandle = setTimeout(resolveTimeout, realNpmSubprocessTimeoutMs);
  });
  const firstResult = await Promise.race([
    closed.then((result) => ({ kind: "closed" as const, result })),
    timeout.then(() => ({ kind: "timeout" as const }))
  ]);
  if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);

  const timedOut = firstResult.kind === "timeout";
  let result: { status: number | null; signal: NodeJS.Signals | null };
  if (timedOut) {
    if (child.pid !== undefined) await stopOwnedProcessGroup(child.pid);
    const afterTermination = await waitForCloseWithin(closed, 5_000);
    if (afterTermination === undefined) {
      throw new Error(`dogfood:${script} npm subprocess timed out and did not close after owned-process cleanup`);
    }
    result = afterTermination;
  } else {
    result = firstResult.result;
    if (child.pid !== undefined) await stopOwnedProcessGroup(child.pid);
  }

  return { ...result, error, stdout, stderr, timedOut };
};

const writeText = (path: string, content: string): void => {
  const actualPath = resolveTestSessionPath(path);
  fs.mkdirSync(join(actualPath, ".."), { recursive: true });
  fs.writeFileSync(actualPath, content, "utf8");
};

const makeBuildContext = (): BuildContext => {
  const parent = temporaryDirectory();
  const repositoryPath = join(parent, "repository");
  const extensionPath = join(repositoryPath, "vscode-extension");
  fs.mkdirSync(extensionPath, { recursive: true });
  const extensionPackage = {
    name: "nuinuicad",
    main: "./dist/extension.js",
    contributes: {
      viewsContainers: { activitybar: [{ icon: "media/spline.svg" }] },
      commands: [{ icon: { light: "media/spline.svg", dark: "media/spline.svg" } }],
      languages: [{ id: "nui", configuration: "./language-configuration.json" }],
      grammars: [{ language: "nui", path: "./syntaxes/nui.tmLanguage.json" }]
    }
  };
  writeText(join(extensionPath, "package.json"), JSON.stringify(extensionPackage));
  writeText(join(extensionPath, "package.nls.json"), "{}\n");
  writeText(join(extensionPath, "package.nls.ja.json"), "{}\n");
  writeText(join(extensionPath, "language-configuration.json"), "{}\n");
  writeText(join(extensionPath, "syntaxes", "nui.tmLanguage.json"), "{\"scopeName\":\"source.nui\"}\n");
  writeText(join(extensionPath, "media", "spline.svg"), "<svg/>\n");
  writeText(join(extensionPath, "media", "print-calibration-A4.nui"), fs.readFileSync(resolve("vscode-extension/media/print-calibration-A4.nui"), "utf8"));
  writeText(join(extensionPath, "media", "nested", "extra.svg"), "<svg/>\n");
  writeText(join(extensionPath, "dist", "extension.js"), "extension runtime\n");
  writeText(join(extensionPath, "dist", "webview.js"), "webview runtime\n");
  writeText(join(extensionPath, "dist", "webview.css"), "body{}\n");

  writeText(join(extensionPath, "src", "extension.ts"), "must not ship\n");
  writeText(join(extensionPath, "README.md"), "must not ship\n");
  writeText(join(extensionPath, "dist", "webview.js.map"), "must not ship\n");
  writeText(join(extensionPath, "node_modules", "not-runtime", "index.js"), "must not ship\n");

  const evaluatorName = process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio";
  const evaluatorPath = join(repositoryPath, "rust-evaluator", "target", "release", evaluatorName);
  writeText(evaluatorPath, "release evaluator binary\n");
  if (process.platform !== "win32") fs.chmodSync(evaluatorPath, 0o755);

  return {
    parent,
    repositoryPath,
    dogfoodRoot: join(parent, "dogfood-root"),
    events: []
  };
};

const buildOverrides = (
  context: BuildContext,
  gitState: GitState = {},
  overrides: DogfoodDependencyOverrides = {}
): DogfoodDependencyOverrides => ({
  repositoryPath: context.repositoryPath,
  homeDirectory: () => context.parent,
  workingDirectory: () => context.parent,
  platform: process.platform,
  architecture: process.arch,
  environment: {},
  createTemporaryId: (() => {
    let id = 0;
    return () => `test-${++id}`;
  })(),
  fetchOrigin: () => { context.events.push("fetch"); },
  getBranch: () => gitState.branch ?? "main",
  getWorkingTreeStatus: () => {
    gitState.statusCalls = (gitState.statusCalls ?? 0) + 1;
    return gitState.status ?? "";
  },
  getHeadSha: () => gitState.headSha ?? SHA_A,
  getOriginMainSha: () => gitState.originMainSha ?? gitState.headSha ?? SHA_A,
  buildVscode: () => { context.events.push("build:vscode"); },
  buildEvaluator: () => { context.events.push("build:evaluator"); },
  print: () => undefined,
  ...overrides
});

const buildSelectedSnapshot = (context: BuildContext, sha = SHA_A): ReturnType<typeof buildDogfood> =>
  buildDogfood(["--root", context.dogfoodRoot], buildOverrides(context, { headSha: sha, originMainSha: sha }));

const buildSelectedSnapshotForPlatform = (
  context: BuildContext,
  sha: string,
  platform: string
): ReturnType<typeof buildDogfood> =>
  buildDogfood(["--root", context.dogfoodRoot, "--tested-head", sha], buildOverrides(context, {
    branch: "topic-branch",
    headSha: sha
  }, { platform }));

const snapshotPathFor = (context: BuildContext, identity: string): string =>
  join(context.dogfoodRoot, "snapshots", identity);

const gcFixtureFileSystem = (
  birthtimeFor: (sha: string) => number = (sha) => Number.parseInt(sha[0] ?? "0", 16) * 1000 + 1
): DogfoodFileSystem => new Proxy(fs as unknown as DogfoodFileSystem, {
  get(target, property) {
    if (property === "statSync") {
      return (path: string): ReturnType<typeof fs.statSync> => {
        const stat = fs.statSync(path);
        const identity = basename(path);
        const sha = /^[0-9a-f]{40}-/.test(identity) && basename(dirname(path)) === "snapshots"
          ? identity.slice(0, 40)
          : undefined;
        if (sha === undefined) return stat;
        const birthtimeMs = birthtimeFor(sha);
        return new Proxy(stat, {
          get(stats, key, receiver) {
            if (key === "birthtimeMs") return birthtimeMs;
            if (key === "birthtime") return new Date(birthtimeMs);
            return Reflect.get(stats, key, receiver) as unknown;
          }
        });
      };
    }
    const value = Reflect.get(target, property) as unknown;
    return typeof value === "function" ? value.bind(target) : value;
  }
});

const gcProcessList = (...commands: string[]): string => [
  `${process.pid} 1 node --import tsx scripts/dogfood/build.ts`,
  `1 0 /sbin/launchd`,
  ...commands.map((command, index) => `${process.pid + 100 + index} 1 ${command}`)
].join("\n");

const gcBuildInvocationProcessList = (ancestorSnapshotPath?: string): string => {
  const shellPid = Math.max(process.pid + 10_000, 50_000);
  const npmPid = shellPid + 1;
  const callerShellPid = shellPid + 2;
  const snapshotArgument = ancestorSnapshotPath === undefined ? "" : ` --extensionDevelopmentPath=${ancestorSnapshotPath}/extension`;
  return [
    `${process.pid} ${shellPid} ${process.execPath} --import tsx scripts/dogfood/build.ts --root /tmp/dogfood`,
    `${shellPid} ${npmPid} /bin/sh -c 'node --import tsx scripts/dogfood/build.ts --root /tmp/dogfood${snapshotArgument}'`,
    `${npmPid} ${callerShellPid} node /checkout/node_modules/npm/bin/npm-cli.js run dogfood:build -- --root /tmp/dogfood`,
    `${callerShellPid} 1 /bin/zsh -c 'npm run dogfood:build -- --root /tmp/dogfood'`,
    `1 0 /sbin/launchd`
  ].join("\n");
};

const gcBuildOverrides = (
  context: BuildContext,
  sha: string,
  overrides: DogfoodDependencyOverrides = {}
): DogfoodDependencyOverrides => buildOverrides(context, { headSha: sha }, {
  platform: "darwin",
  fileSystem: gcFixtureFileSystem(),
  readProcessList: () => gcProcessList(),
  ...overrides
});

const buildGcSnapshot = (context: BuildContext, sha: string, overrides: DogfoodDependencyOverrides = {}): ReturnType<typeof buildDogfood> =>
  buildDogfood(["--root", context.dogfoodRoot, "--tested-head", sha], gcBuildOverrides(context, sha, overrides));

const snapshotEntries = (context: BuildContext): string[] =>
  fs.readdirSync(join(context.dogfoodRoot, "snapshots")).filter((name) => !name.startsWith(".tmp-")).sort();

const numberedSha = (number: number): string => String(number).repeat(40);

const prepareSkippedGcSnapshots = (context: BuildContext, count: number): void => {
  for (let number = 1; number <= count; number += 1) {
    const sha = numberedSha(number);
    buildGcSnapshot(context, sha, { readProcessList: () => "" });
  }
};

const selectedIdentity = (context: BuildContext): string =>
  (JSON.parse(currentSelectionText(context)) as { identity: string }).identity;

const currentSelectionText = (context: BuildContext): string =>
  fs.readFileSync(join(context.dogfoodRoot, "current.json"), "utf8");

const launchOverrides = (
  context: BuildContext,
  overrides: DogfoodDependencyOverrides = {}
): DogfoodDependencyOverrides => {
  const { fileSystem: underlyingFileSystem, ...otherOverrides } = overrides;
  return {
    repositoryPath: context.repositoryPath,
    homeDirectory: () => context.parent,
    workingDirectory: () => context.parent,
    environment: {},
    platform: process.platform,
    architecture: process.arch,
    fileSystem: underlyingFileSystem !== undefined && shortSessionFileSystems.has(underlyingFileSystem)
      ? underlyingFileSystem
      : createShortSessionTestFileSystem(context, underlyingFileSystem ?? fs as unknown as DogfoodFileSystem),
    readMacExecutables: () => gcProcessList(),
    print: () => undefined,
    ...otherOverrides
  };
};

const makeMacApplicationFixture = (parent: string): ValidatedMacApplication => {
  const appPath = join(parent, "Visual Studio Code.app");
  const executablePath = join(appPath, "Contents", "MacOS", "Code");
  const cliPath = join(appPath, "Contents", "Resources", "app", "bin", "code");
  writeText(join(appPath, "Contents", "Info.plist"), "fixture plist\n");
  writeText(executablePath, "fixture app executable\n");
  writeText(cliPath, "fixture CLI executable\n");
  fs.chmodSync(executablePath, 0o755);
  fs.chmodSync(cliPath, 0o755);
  return { executablePath, cliPath };
};

const failingOrSuccessfulSpawn = (
  capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions },
  exitCode = 0
): DogfoodDependencies["spawn"] => (command, args, options) => {
  capture.command = command;
  capture.args = args;
  capture.options = options;
  const child = new EventEmitter();
  queueMicrotask(() => child.emit("exit", exitCode));
  return child as unknown as Pick<import("node:child_process").ChildProcess, "once">;
};

type JapaneseMetadataFixtureOptions = {
  malformed?: boolean;
  hash?: string | null;
  extensionId?: string;
  translationPath?: string;
  createTranslation?: boolean;
  includeJapaneseExtension?: boolean;
};

const launchDirectoryArgument = (args: readonly string[], name: string): string => {
  const prefix = `${name}=`;
  const argument = args.find((entry) => entry.startsWith(prefix));
  if (argument === undefined) throw new Error(`Missing ${name} in captured launch args`);
  return argument.slice(prefix.length);
};

const writeJapaneseLanguagePackMetadata = (
  userDataPath: string,
  extensionsPath: string,
  options: JapaneseMetadataFixtureOptions = {}
): string => {
  const metadataPath = posix.join(userDataPath, "languagepacks.json");
  if (options.malformed) {
    writeText(metadataPath, "{\"ja\":\n");
    return resolveTestSessionPath(metadataPath);
  }
  const translationPath = options.translationPath ?? posix.join(
    extensionsPath,
    "ms-ceintl.vscode-language-pack-ja-1.0.0",
    "translations",
    "main.i18n.json"
  );
  if (options.createTranslation !== false) writeText(translationPath, "{}\n");
  const japaneseEntry: Record<string, unknown> = {
    hash: options.hash === undefined ? "japanese-pack-hash" : options.hash,
    extensions: options.includeJapaneseExtension === false ? [] : [{
      extensionIdentifier: {
        id: options.extensionId ?? "MS-CEINTL.vscode-language-pack-ja",
        uuid: "test-language-pack-uuid"
      },
      version: "1.0.0"
    }],
    translations: { vscode: translationPath }
  };
  writeText(metadataPath, `${JSON.stringify({ ja: japaneseEntry }, null, 2)}\n`);
  return resolveTestSessionPath(metadataPath);
};

const createControlledSpawn = () => {
  const calls: Array<{ command: string; args: string[]; options: DogfoodSpawnOptions }> = [];
  const children: EventEmitter[] = [];
  const waiters = new Map<number, () => void>();
  const waitForCall = (count: number): Promise<void> => {
    if (calls.length >= count) return Promise.resolve();
    return new Promise((resolveWaiter) => waiters.set(count, resolveWaiter));
  };
  const spawn = vi.fn((command: string, args: string[], options: DogfoodSpawnOptions) => {
    const child = new EventEmitter();
    child.on("error", () => undefined);
    child.on("close", () => undefined);
    calls.push({ command, args, options });
    children.push(child);
    for (const [count, resolveWaiter] of waiters) {
      if (calls.length >= count) {
        waiters.delete(count);
        resolveWaiter();
      }
    }
    return child as unknown as Pick<import("node:child_process").ChildProcess, "once">;
  });
  return { spawn, calls, children, waitForCall };
};

describe("dogfood snapshot identity and paths", () => {
  it.skipIf(process.platform !== "darwin")("runs both npm dogfood scripts through the installed Node tsx preload with long temp paths", async () => {
    const parent = temporaryDirectory();
    const longTemporaryPath = join(parent, "a".repeat(55), "長い作業用一時ディレクトリ".repeat(5), `runtime-${"b".repeat(45)}`);
    fs.mkdirSync(longTemporaryPath, { recursive: true });
    expect(fs.statSync(longTemporaryPath).isDirectory()).toBe(true);
    expect(Buffer.byteLength(longTemporaryPath, "utf8")).toBeGreaterThan(103);

    for (const [script, diagnostic] of [
      ["build", "Unknown dogfood:build option"],
      ["launch", "Unknown dogfood:launch option"]
    ] as const) {
      const result = await runBoundedDogfoodNpm(script, "--__nui1954_invalid", longTemporaryPath);
      const output = `${result.stdout}${result.stderr}`;
      expect(result.timedOut, `npm run dogfood:${script} exceeded ${realNpmSubprocessTimeoutMs}ms`).toBe(false);
      expect(result.error).toBeUndefined();
      expect(result.signal).toBeNull();
      expect(result.status).toBe(1);
      expect(output).toContain(diagnostic);
      expect(output).not.toContain("listen EINVAL");
    }
  }, 90_000);

  it("derives an exact deterministic identity and metadata for the process tuple", () => {
    const identity = createSnapshotIdentity(SHA_A, process.platform, process.arch);
    expect(identity).toBe(`${SHA_A}-${process.platform}-${process.arch}`);

    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context, SHA_A);
    expect(metadata).toMatchObject({
      schemaVersion: 1,
      identity,
      gitSha: SHA_A,
      platform: process.platform,
      architecture: process.arch,
      extensionPath: "extension",
      evaluatorPath: process.platform === "win32" ? "bin/evaluation_stdio.exe" : "bin/evaluation_stdio"
    });
  });

  it("resolves the default root and --root overrides to absolute paths", () => {
    const home = join(tmpdir(), "home-for-dogfood");
    const cwd = join(tmpdir(), "workdir-for-dogfood");
    expect(defaultDogfoodRoot(home)).toBe(resolve(home, ".nuinuicad", "dogfood"));
    expect(resolveDogfoodRoot(undefined, { homeDirectory: () => home, workingDirectory: () => cwd }))
      .toBe(resolve(home, ".nuinuicad", "dogfood"));
    expect(resolveDogfoodRoot("relative-dogfood", { homeDirectory: () => home, workingDirectory: () => cwd }))
      .toBe(resolve(cwd, "relative-dogfood"));
    expect(parseBuildArguments(["--root", "/tmp/dogfood"])).toEqual({ root: "/tmp/dogfood" });
    expect(() => parseBuildArguments(["--root", ""])).toThrow("Missing path after --root");
    expect(parseLaunchArguments(["--root", "/tmp/dogfood", "pattern.nui"]))
      .toEqual({ root: "/tmp/dogfood", target: "pattern.nui" });

    const context = makeBuildContext();
    const relativeRoot = "dogfood-override";
    const metadata = buildDogfood(["--root", relativeRoot], buildOverrides(context, {}, {
      workingDirectory: () => context.parent
    }));
    expect(fs.existsSync(join(context.parent, relativeRoot, "snapshots", metadata.identity, "snapshot.json"))).toBe(true);
  });

  it("parses exact-SHA build and launch options and rejects invalid combinations", () => {
    expect(parseBuildArguments(["--root", "/tmp/dogfood", "--tested-head", SHA_A]))
      .toEqual({ root: "/tmp/dogfood", testedHead: SHA_A });
    expect(() => parseBuildArguments(["--root", "--tested-head", SHA_A]))
      .toThrow("Missing path after --root");
    expect(() => parseBuildArguments(["--root", "--surprise"]))
      .toThrow("Missing path after --root");
    expect(parseBuildArguments(["--tested-head", SHA_A])).toEqual({ testedHead: SHA_A });
    expect(() => parseBuildArguments(["--tested-head"])).toThrow("Missing SHA after --tested-head");
    expect(() => parseBuildArguments(["--tested-head", "--root", "/tmp/dogfood"]))
      .toThrow("Missing SHA after --tested-head");
    expect(() => parseBuildArguments(["--tested-head", "A".repeat(40)]))
      .toThrow("full lowercase 40-character Git SHA");
    expect(() => parseBuildArguments(["--tested-head", SHA_A, "--tested-head", SHA_B]))
      .toThrow("Use --tested-head at most once");

    expect(parseLaunchArguments([
      "--root", "/tmp/dogfood", "--tested-sha", SHA_A, "--isolated", "--locale", "ja", "--", "/tmp/pattern.nui"
    ])).toEqual({ root: "/tmp/dogfood", testedSha: SHA_A, isolated: true, locale: "ja", target: "/tmp/pattern.nui" });
    expect(() => parseLaunchArguments(["--root", "--tested-sha", SHA_A, "--isolated", "/tmp/pattern.nui"]))
      .toThrow("Missing path after --root");
    expect(() => parseLaunchArguments(["--root", "--isolated", "--tested-sha", SHA_A, "/tmp/pattern.nui"]))
      .toThrow("Missing path after --root");
    expect(() => parseLaunchArguments(["--root", "--locale", "ja"]))
      .toThrow("Missing path after --root");
    expect(() => parseLaunchArguments(["--root", "--surprise"]))
      .toThrow("Missing path after --root");
    expect(parseLaunchArguments(["--tested-sha", SHA_A, "pattern.nui"]))
      .toEqual({ testedSha: SHA_A, target: "pattern.nui" });
    expect(() => parseLaunchArguments(["--tested-sha"])).toThrow("Missing SHA after --tested-sha");
    expect(() => parseLaunchArguments(["--tested-sha", "bad"]))
      .toThrow("full lowercase 40-character Git SHA");
    expect(() => parseLaunchArguments(["--tested-sha", SHA_A, "--tested-sha", SHA_B]))
      .toThrow("Use --tested-sha at most once");
    expect(() => parseLaunchArguments(["--isolated"])).toThrow("requires --tested-sha");
    expect(() => parseLaunchArguments(["--tested-sha", SHA_A, "--isolated", "--isolated"]))
      .toThrow("Use --isolated at most once");
    expect(() => parseLaunchArguments(["--tested-sha", SHA_A, "--locale", "ja"]))
      .toThrow("--locale requires --isolated");
    expect(() => parseLaunchArguments(["--tested-sha", SHA_A, "--isolated", "--locale"]))
      .toThrow("Missing locale after --locale");
    expect(() => parseLaunchArguments(["--tested-sha", SHA_A, "--isolated", "--locale", "en"]))
      .toThrow("Unsupported dogfood:launch locale");
    expect(() => parseLaunchArguments([
      "--tested-sha", SHA_A, "--isolated", "--locale", "ja", "--locale", "ja"
    ])).toThrow("Use --locale at most once");
  });
});

describe("dogfood build and immutable publication", () => {
  it("copies only allowlisted runtime resources and records deterministic content hashes", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    const relativeFiles: string[] = [];
    const walk = (directory: string, relative = ""): void => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const nextRelative = relative ? `${relative}/${entry.name}` : entry.name;
        const absolute = join(directory, entry.name);
        if (entry.isDirectory()) walk(absolute, nextRelative);
        else relativeFiles.push(nextRelative);
      }
    };
    walk(snapshotPath);

    expect(relativeFiles.sort()).toEqual([...Object.keys(metadata.files), "snapshot.json"].sort());
    expect(Object.keys(metadata.files)).toContain("extension/package.nls.ja.json");
    expect(Object.keys(metadata.files)).toContain("extension/media/nested/extra.svg");
    const calibrationPath = "extension/media/print-calibration-A4.nui";
    const packagedCalibration = fs.readFileSync(join(snapshotPath, calibrationPath));
    expect(packagedCalibration).toEqual(fs.readFileSync(resolve("vscode-extension/media/print-calibration-A4.nui")));
    expect(metadata.files[calibrationPath]).toBe(createHash("sha256").update(packagedCalibration).digest("hex"));
    const {readBundledPrintCalibrationSource}=await import("../../vscode-extension/src/printCalibrationSource");
    expect(await readBundledPrintCalibrationSource(join(snapshotPath,"extension"))).toBe(packagedCalibration.toString("utf8"));
    expect(Object.keys(metadata.files)).toContain("extension/syntaxes/nui.tmLanguage.json");
    expect(relativeFiles).not.toContain("extension/snippets/nui.json");
    expect(relativeFiles).not.toContain("extension/src/extension.ts");
    expect(relativeFiles).not.toContain("extension/README.md");
    expect(relativeFiles).not.toContain("extension/dist/webview.js.map");
    expect(relativeFiles).not.toContain("extension/node_modules/not-runtime/index.js");
    expect(relativeFiles).not.toContain("rust-evaluator/target/release/evaluation_stdio");

    const extensionHash = createHash("sha256")
      .update(fs.readFileSync(join(snapshotPath, "extension", "dist", "extension.js")))
      .digest("hex");
    expect(metadata.files["extension/dist/extension.js"]).toBe(extensionHash);
    expect(validateSnapshot(snapshotPath, { platform: process.platform, architecture: process.arch })).toEqual(metadata);
  });

  it("includes exactly declared TS preview runtime files and requires its geometry artifact", () => {
    const context=makeBuildContext(),extension=join(context.repositoryPath,"vscode-extension");
    const manifestPath=join(extension,"package.json");
    writeText(manifestPath,JSON.stringify({...JSON.parse(fs.readFileSync(manifestPath,"utf8")),nuinuiPatternRuntime:true}));
    const base="dist/pattern-runtime/";
    const native=base+`node_modules/@esbuild/${process.platform}-${process.arch}/`;
    const resources=["dist/pattern-webview/webview.js","dist/pattern-webview/webview.css",base+"compiler.mjs",base+"geometry.wasm",
      base+"node_modules/esbuild/package.json",base+"node_modules/esbuild/LICENSE.md",base+"node_modules/esbuild/lib/main.js",
      base+"node_modules/typescript/package.json",base+"node_modules/typescript/LICENSE.txt",base+"node_modules/typescript/ThirdPartyNoticeText.txt",
      base+"node_modules/typescript/lib/typescript.js",base+"node_modules/typescript/lib/lib.es2023.d.ts",native+"package.json",native+(process.platform==="win32"?"esbuild.exe":"bin/esbuild")];
    for(const file of resources)writeText(join(extension,file),file);
    const wasm=join(extension,base,"geometry.wasm");fs.rmSync(wasm);
    expect(()=>buildSelectedSnapshot(context)).toThrow(/geometry.wasm/);writeText(wasm,"wasm");
    const extra=join(extension,base,"author-source.ts");writeText(extra,"disallowed");
    expect(()=>buildSelectedSnapshot(context)).toThrow(/Unexpected pattern runtime file/);fs.rmSync(extra);
    const snapshot=buildSelectedSnapshot(context);
    for(const file of resources)expect(Object.hasOwn(snapshot.files,`extension/${file}`)).toBe(true);
    expect(validateSnapshot(snapshotPathFor(context,snapshot.identity),{platform:process.platform,architecture:process.arch})).toEqual(snapshot);
  });

  it("requires the calibration Source for a new snapshot, but validates older manifests", () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    const calibrationPath = "extension/media/print-calibration-A4.nui";
    // A previously published snapshot without this resource remains valid.
    const oldFiles = {...metadata.files};
    delete oldFiles[calibrationPath];
    fs.rmSync(join(snapshotPath, calibrationPath));
    fs.writeFileSync(join(snapshotPath, "snapshot.json"), JSON.stringify({...metadata, files:oldFiles}), "utf8");
    expect(validateSnapshot(snapshotPath, { platform: process.platform, architecture: process.arch })).toMatchObject({files:oldFiles});

    const missing = makeBuildContext();
    fs.rmSync(join(missing.repositoryPath, "vscode-extension", "media", "print-calibration-A4.nui"));
    expect(() => buildSelectedSnapshot(missing)).toThrow("Missing required extension runtime file media/print-calibration-A4.nui");
    expect(fs.existsSync(join(missing.dogfoodRoot, "current.json"))).toBe(false);
  });

  it("rejects a missing required language configuration before publishing a snapshot", () => {
    const context = makeBuildContext();
    fs.rmSync(join(context.repositoryPath, "vscode-extension", "language-configuration.json"));

    expect(() => buildSelectedSnapshot(context)).toThrow("Missing required extension runtime file language-configuration.json");
    expect(fs.existsSync(join(context.dogfoodRoot, "current.json"))).toBe(false);
  });

  it("rejects an immutable snapshot with a required language configuration missing", () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    fs.rmSync(join(snapshotPath, "extension", "language-configuration.json"));

    expect(() => validateSnapshot(snapshotPath, { platform: process.platform, architecture: process.arch }))
      .toThrow("runtime file set differs");
  });

  it("rejects an immutable snapshot whose manifest omits a required runtime file", () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    const manifestWithoutLanguageConfiguration = { ...metadata.files };
    delete manifestWithoutLanguageConfiguration["extension/language-configuration.json"];
    fs.writeFileSync(join(snapshotPath, "snapshot.json"), JSON.stringify({
      ...metadata,
      files: manifestWithoutLanguageConfiguration
    }, null, 2), "utf8");

    expect(() => validateSnapshot(snapshotPath, { platform: process.platform, architecture: process.arch }))
      .toThrow("missing required runtime file: extension/language-configuration.json");
  });

  it("rejects tampered required extension content by its recorded hash", () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    fs.appendFileSync(join(snapshotPath, "extension", "dist", "extension.js"), "corrupt\n", "utf8");

    expect(() => validateSnapshot(snapshotPath, { platform: process.platform, architecture: process.arch }))
      .toThrow("content hash mismatch: extension/dist/extension.js");
  });

  it("fetches origin before accepting a fresh clean main HEAD and selects only after snapshot publication", () => {
    const context = makeBuildContext();
    const events: string[] = [];
    let originMainSha = SHA_B;
    const realFileSystem = fs as unknown as DogfoodFileSystem;
    const observedFileSystem = new Proxy(realFileSystem, {
      get(target, property) {
        if (property === "renameSync") {
          return (from: string, to: string): void => {
            if (to === join(context.dogfoodRoot, "current.json")) {
              const selectedSnapshotPath = snapshotPathFor(context, SHA_B + `-${process.platform}-${process.arch}`);
              expect(fs.existsSync(join(selectedSnapshotPath, "snapshot.json"))).toBe(true);
              expect(validateSnapshot(selectedSnapshotPath).gitSha).toBe(SHA_B);
              events.push("select-current");
            } else {
              events.push("publish-snapshot");
            }
            fs.renameSync(from, to);
          };
        }
        const value = Reflect.get(target, property) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      }
    }) as DogfoodFileSystem;
    const overrides = buildOverrides(context, { headSha: SHA_B }, {
      fileSystem: observedFileSystem,
      fetchOrigin: () => {
        context.events.push("fetch");
        originMainSha = SHA_B;
      },
      getOriginMainSha: () => originMainSha,
      buildVscode: () => context.events.push("build:vscode"),
      buildEvaluator: () => context.events.push("build:evaluator")
    });
    overrides.getWorkingTreeStatus = () => "";
    const metadata = buildDogfood(["--root", context.dogfoodRoot], overrides);

    expect(metadata.gitSha).toBe(SHA_B);
    expect(context.events.slice(0, 3)).toEqual(["fetch", "build:vscode", "build:evaluator"]);
    expect(events).toEqual(["publish-snapshot", "select-current"]);
    expect(JSON.parse(currentSelectionText(context)) as unknown).toEqual({ schemaVersion: 1, identity: metadata.identity });
  });

  it.each([
    ["build", (context: BuildContext) => buildOverrides(context, { headSha: SHA_B, originMainSha: SHA_B }, {
      buildVscode: () => { throw new Error("build rejected"); }
    })],
    ["copy", (context: BuildContext) => {
      fs.rmSync(join(context.repositoryPath, "vscode-extension", "dist", "webview.css"));
      return buildOverrides(context, { headSha: SHA_B, originMainSha: SHA_B });
    }],
    ["validation", (context: BuildContext) => {
      const base = fs as unknown as DogfoodFileSystem;
      const fileSystem = new Proxy(base, {
        get(target, property) {
          if (property === "writeFileSync") {
            const original = Reflect.get(target, property) as (...args: unknown[]) => unknown;
            return (...args: unknown[]): unknown => {
              if (typeof args[0] === "string" && args[0].endsWith("snapshot.json")) {
                const metadata = JSON.parse(String(args[1])) as Record<string, unknown>;
                metadata.schemaVersion = 99;
                return original.call(target, args[0], JSON.stringify(metadata), "utf8");
              }
              return original.apply(target, args);
            };
          }
          const value = Reflect.get(target, property) as unknown;
          return typeof value === "function" ? value.bind(target) : value;
        }
      }) as DogfoodFileSystem;
      return buildOverrides(context, { headSha: SHA_B, originMainSha: SHA_B }, { fileSystem });
    }]
  ] as const)("preserves the prior current selection when %s fails", (_failureKind, getOverrides) => {
    const context = makeBuildContext();
    const initial = buildSelectedSnapshot(context, SHA_A);
    const previousSelection = currentSelectionText(context);
    expect(() => buildDogfood(["--root", context.dogfoodRoot], getOverrides(context))).toThrow();
    expect(currentSelectionText(context)).toBe(previousSelection);
    expect(validateSnapshot(snapshotPathFor(context, initial.identity)).gitSha).toBe(SHA_A);
  });

  it("rejects a checkout that becomes dirty after build and copy", () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context, SHA_A);
    const priorSelection = currentSelectionText(context);
    let statusReads = 0;
    const overrides = buildOverrides(context, { headSha: SHA_B, originMainSha: SHA_B }, {
      getWorkingTreeStatus: () => (++statusReads === 1 ? "" : " M vscode-extension/dist/extension.js")
    });
    expect(() => buildDogfood(["--root", context.dogfoodRoot], overrides)).toThrow("left the source checkout dirty");
    expect(fs.existsSync(snapshotPathFor(context, `${SHA_B}-${process.platform}-${process.arch}`))).toBe(false);
    expect(currentSelectionText(context)).toBe(priorSelection);
  });

  it.each([
    ["dirty checkout", { status: " M src/file.ts" }, "clean working tree"],
    ["non-main checkout", { branch: "sayosomi/say-443-topic" }, "requires branch main"],
    ["HEAD mismatch", { headSha: SHA_A, originMainSha: SHA_B }, "HEAD to equal freshly fetched origin/main"]
  ] as const)("rejects a %s before running either production build", (_caseName, state, message) => {
    const context = makeBuildContext();
    const overrides = buildOverrides(context, state);
    expect(() => buildDogfood(["--root", context.dogfoodRoot], overrides)).toThrow(message);
    expect(context.events).toEqual(["fetch"]);
  });

  it.each(["topic branch", "detached HEAD"] as const)(
    "builds an explicitly tested SHA from a %s after fetch and exact clean-state proof",
    (checkoutKind) => {
      const context = makeBuildContext();
      const events: string[] = [];
      const getBranch = vi.fn(() => checkoutKind === "detached HEAD" ? "" : "topic-branch");
      const getOriginMainSha = vi.fn(() => SHA_B);
      const overrides = buildOverrides(context, { headSha: SHA_A }, {
        fetchOrigin: () => events.push("fetch"),
        getBranch,
        getWorkingTreeStatus: () => { events.push("status"); return ""; },
        getHeadSha: () => { events.push("head"); return SHA_A; },
        getOriginMainSha,
        buildVscode: () => events.push("build:vscode"),
        buildEvaluator: () => events.push("build:evaluator")
      });

      const metadata = buildDogfood(["--root", context.dogfoodRoot, "--tested-head", SHA_A], overrides);

      expect(metadata.gitSha).toBe(SHA_A);
      expect(events[0]).toBe("fetch");
      expect(events.slice(1, 4)).toEqual(["status", "head", "build:vscode"]);
      expect(events).toContain("build:evaluator");
      expect(getBranch).not.toHaveBeenCalled();
      expect(getOriginMainSha).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["wrong exact HEAD", { headSha: SHA_B }, "equal --tested-head"],
    ["dirty checkout", { status: "?? unfinished.txt" }, "clean working tree"]
  ] as const)("rejects an explicit tested-head %s before building or selecting", (_caseName, state, message) => {
    const context = makeBuildContext();
    const buildVscode = vi.fn();
    const buildEvaluator = vi.fn();
    expect(() => buildDogfood(["--root", context.dogfoodRoot, "--tested-head", SHA_A], buildOverrides(context, state, {
      buildVscode,
      buildEvaluator
    }))).toThrow(message);
    expect(context.events).toEqual(["fetch"]);
    expect(buildVscode).not.toHaveBeenCalled();
    expect(buildEvaluator).not.toHaveBeenCalled();
    expect(fs.existsSync(join(context.dogfoodRoot, "current.json"))).toBe(false);
  });

  it("rechecks the exact HEAD before publishing and leaves no mislabeled snapshot", () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context, SHA_A);
    const priorSelection = currentSelectionText(context);
    let headReads = 0;
    const overrides = buildOverrides(context, { headSha: SHA_B }, {
      getHeadSha: () => (++headReads === 1 ? SHA_B : SHA_A),
      buildVscode: () => undefined,
      buildEvaluator: () => undefined
    });

    expect(() => buildDogfood(["--root", context.dogfoodRoot, "--tested-head", SHA_B], overrides))
      .toThrow("source HEAD changed");
    expect(fs.existsSync(snapshotPathFor(context, `${SHA_B}-${process.platform}-${process.arch}`))).toBe(false);
    expect(currentSelectionText(context)).toBe(priorSelection);
  });

  it("rechecks the exact HEAD immediately before selecting a newly published snapshot", () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context, SHA_A);
    const priorSelection = currentSelectionText(context);
    let headReads = 0;
    const overrides = buildOverrides(context, { headSha: SHA_B }, {
      getHeadSha: () => (++headReads <= 2 ? SHA_B : SHA_A),
      buildVscode: () => undefined,
      buildEvaluator: () => undefined
    });

    expect(() => buildDogfood(["--root", context.dogfoodRoot, "--tested-head", SHA_B], overrides))
      .toThrow("source HEAD changed");
    expect(fs.existsSync(snapshotPathFor(context, `${SHA_B}-${process.platform}-${process.arch}`))).toBe(true);
    expect(currentSelectionText(context)).toBe(priorSelection);
  });

  it("rechecks clean state before selecting a newly published snapshot", () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context, SHA_A);
    const priorSelection = currentSelectionText(context);
    let statusReads = 0;
    const overrides = buildOverrides(context, { headSha: SHA_B }, {
      getWorkingTreeStatus: () => (++statusReads <= 2 ? "" : " M late-change.ts"),
      buildVscode: () => undefined,
      buildEvaluator: () => undefined
    });

    expect(() => buildDogfood(["--root", context.dogfoodRoot, "--tested-head", SHA_B], overrides))
      .toThrow("refusing to select a snapshot");
    expect(fs.existsSync(snapshotPathFor(context, `${SHA_B}-${process.platform}-${process.arch}`))).toBe(true);
    expect(currentSelectionText(context)).toBe(priorSelection);
  });

  it("rechecks source state before selecting an existing immutable snapshot", () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context, SHA_A);
    buildSelectedSnapshot(context, SHA_B);
    fs.writeFileSync(join(context.dogfoodRoot, "current.json"), `${JSON.stringify({ schemaVersion: 1, identity: `${SHA_A}-${process.platform}-${process.arch}` }, null, 2)}\n`);
    const priorSelection = currentSelectionText(context);
    let statusReads = 0;
    const overrides = buildOverrides(context, { headSha: SHA_B, originMainSha: SHA_B }, {
      getWorkingTreeStatus: () => (++statusReads === 1 ? "" : "?? new-file.ts")
    });

    expect(() => buildDogfood(["--root", context.dogfoodRoot], overrides)).toThrow("refusing to select a snapshot");
    expect(currentSelectionText(context)).toBe(priorSelection);
  });

  it("validates an existing immutable identity without rebuilding or rewriting it", () => {
    const context = makeBuildContext();
    const initial = buildSelectedSnapshot(context, SHA_A);
    const snapshotPath = snapshotPathFor(context, initial.identity);
    const metadataPath = join(snapshotPath, "snapshot.json");
    const originalMetadata = fs.readFileSync(metadataPath, "utf8");
    const buildVscode = vi.fn();
    const buildEvaluator = vi.fn();

    const repeated = buildDogfood(["--root", context.dogfoodRoot], buildOverrides(context, { headSha: SHA_A, originMainSha: SHA_A }, {
      buildVscode,
      buildEvaluator
    }));

    expect(repeated).toEqual(initial);
    expect(buildVscode).not.toHaveBeenCalled();
    expect(buildEvaluator).not.toHaveBeenCalled();
    expect(fs.readFileSync(metadataPath, "utf8")).toBe(originalMetadata);
  });

  it("rejects a corrupt existing immutable identity without overwriting it", () => {
    const context = makeBuildContext();
    const initial = buildSelectedSnapshot(context, SHA_A);
    const snapshotPath = snapshotPathFor(context, initial.identity);
    const metadataPath = join(snapshotPath, "snapshot.json");
    fs.writeFileSync(metadataPath, "corrupt immutable metadata\n", "utf8");
    const previousSelection = currentSelectionText(context);
    const buildVscode = vi.fn();

    expect(() => buildDogfood(["--root", context.dogfoodRoot], buildOverrides(context, { headSha: SHA_A, originMainSha: SHA_A }, { buildVscode })))
      .toThrow("Malformed snapshot.json");
    expect(buildVscode).not.toHaveBeenCalled();
    expect(fs.readFileSync(metadataPath, "utf8")).toBe("corrupt immutable metadata\n");
    expect(currentSelectionText(context)).toBe(previousSelection);
  });

  it.each(["snapshot-directory", "current-selection"] as const)(
    "preserves the previous current selection when %s publication fails",
    (publicationBoundary) => {
      const context = makeBuildContext();
      buildSelectedSnapshot(context, SHA_A);
      const previousSelection = currentSelectionText(context);
      const base = fs as unknown as DogfoodFileSystem;
      const fileSystem = new Proxy(base, {
        get(target, property) {
          if (property === "renameSync") {
            return (from: string, to: string): void => {
              const isSnapshotPublication = to === snapshotPathFor(context, `${SHA_B}-${process.platform}-${process.arch}`);
              const isCurrentPublication = to === join(context.dogfoodRoot, "current.json");
              if ((publicationBoundary === "snapshot-directory" && isSnapshotPublication) ||
                  (publicationBoundary === "current-selection" && isCurrentPublication)) {
                throw new Error(`injected ${publicationBoundary} publication failure`);
              }
              fs.renameSync(from, to);
            };
          }
          const value = Reflect.get(target, property) as unknown;
          return typeof value === "function" ? value.bind(target) : value;
        }
      }) as DogfoodFileSystem;

      expect(() => buildDogfood(["--root", context.dogfoodRoot], buildOverrides(context, {
        headSha: SHA_B,
        originMainSha: SHA_B
      }, { fileSystem }))).toThrow(`injected ${publicationBoundary} publication failure`);
      expect(currentSelectionText(context)).toBe(previousSelection);
      if (publicationBoundary === "snapshot-directory") {
        expect(fs.readdirSync(join(context.dogfoodRoot, "snapshots")).some((name) => name.startsWith(".tmp-"))).toBe(false);
      } else {
        expect(fs.existsSync(snapshotPathFor(context, `${SHA_B}-${process.platform}-${process.arch}`))).toBe(true);
      }
      expect(fs.readdirSync(context.dogfoodRoot).some((name) => name.startsWith(".current.json."))).toBe(false);
    }
  );
});

describe("dogfood sequential snapshot garbage collection", () => {
  it("T1 keeps the three newest birthtimes, deletes the older generation, and reports reclaimed bytes", () => {
    const context = makeBuildContext();
    context.dogfoodRoot = join(context.parent, "dogfood root with spaces");
    const timestamps = new Map<string, number>([
      [numberedSha(1), 4_001],
      [numberedSha(2), 1_001],
      [numberedSha(3), 3_001],
      [numberedSha(4), 2_001]
    ]);
    const reports: string[] = [];
    const fileSystem = gcFixtureFileSystem((sha) => timestamps.get(sha) ?? 0);

    for (let number = 1; number <= 4; number += 1) {
      const sha = numberedSha(number);
      buildGcSnapshot(context, sha, {
        fileSystem,
        print: (message) => reports.push(message),
        readProcessList: () => gcProcessList()
      });
    }

    expect(snapshotEntries(context)).toEqual([
      `${numberedSha(1)}-darwin-${process.arch}`,
      `${numberedSha(3)}-darwin-${process.arch}`,
      `${numberedSha(4)}-darwin-${process.arch}`
    ]);
    expect(selectedIdentity(context)).toBe(`${numberedSha(4)}-darwin-${process.arch}`);
    expect(reports.at(-1)).toMatch(/kept=3 deleted=1 approx reclaimed=[1-9]\d* bytes/);
  });

  it("T2 runs after existing-snapshot reselection and leaves its publication birthtime untouched", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 5);
    const oldestIdentity = `${numberedSha(1)}-darwin-${process.arch}`;
    const oldestPath = snapshotPathFor(context, oldestIdentity);
    const originalBirthtime = fs.statSync(oldestPath).birthtimeMs;
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(1), {
      print: (message) => reports.push(message),
      readProcessList: () => gcProcessList()
    });

    expect(snapshotEntries(context)).toEqual([
      oldestIdentity,
      `${numberedSha(3)}-darwin-${process.arch}`,
      `${numberedSha(4)}-darwin-${process.arch}`,
      `${numberedSha(5)}-darwin-${process.arch}`
    ]);
    expect(selectedIdentity(context)).toBe(oldestIdentity);
    expect(fs.statSync(oldestPath).birthtimeMs).toBe(originalBirthtime);
    expect(reports.at(-1)).toMatch(/kept=4 deleted=1/);
  });

  it("T3 retains current and live VS Code snapshots beyond the newest three, including spaced lexical and realpath aliases", () => {
    const context = makeBuildContext();
    const actualRoot = join(context.parent, "dogfood root with spaces");
    const aliasRoot = join(context.parent, "dogfood root alias with spaces");
    fs.mkdirSync(actualRoot, { recursive: true });
    fs.symlinkSync(actualRoot, aliasRoot, "dir");
    context.dogfoodRoot = aliasRoot;
    prepareSkippedGcSnapshots(context, 5);
    const firstPath = snapshotPathFor(context, `${numberedSha(1)}-darwin-${process.arch}`);
    const secondPath = snapshotPathFor(context, `${numberedSha(2)}-darwin-${process.arch}`);
    const processRows = gcProcessList(
      `/Applications/Visual Studio Code.app/Contents/MacOS/Electron --extensionDevelopmentPath=${fs.realpathSync(firstPath)}/extension`,
      `/Applications/Visual Studio Code.app/Contents/MacOS/Electron --extensionDevelopmentPath=${secondPath}/extension`
    );
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(5), {
      print: (message) => reports.push(message),
      readProcessList: () => processRows
    });

    expect(snapshotEntries(context)).toHaveLength(5);
    expect(reports.at(-1)).toMatch(/kept=5 deleted=0/);
  });

  it("T3 keeps live references found in same-invocation wrapper ancestors", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 5);
    const ancestorLivePath = snapshotPathFor(context, `${numberedSha(1)}-darwin-${process.arch}`);
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(5), {
      print: (message) => reports.push(message),
      readProcessList: () => gcBuildInvocationProcessList(ancestorLivePath)
    });

    expect(snapshotEntries(context)).toHaveLength(4);
    expect(snapshotEntries(context)).toContain(`${numberedSha(1)}-darwin-${process.arch}`);
    expect(snapshotEntries(context)).not.toContain(`${numberedSha(2)}-darwin-${process.arch}`);
    expect(reports.at(-1)).toMatch(/kept=4 deleted=1/);
  });

  it("protects a validated snapshot for another platform instead of inferring it is disposable", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    const otherPlatformSha = numberedSha(0);
    buildDogfood(["--root", context.dogfoodRoot, "--tested-head", otherPlatformSha], buildOverrides(context, {
      headSha: otherPlatformSha
    }, {
      platform: "linux",
      readProcessList: () => ""
    }));

    buildGcSnapshot(context, numberedSha(4), { readProcessList: () => gcProcessList() });

    expect(snapshotEntries(context)).toContain(`${otherPlatformSha}-linux-${process.arch}`);
    expect(snapshotEntries(context)).not.toContain(`${numberedSha(1)}-darwin-${process.arch}`);
    expect(snapshotEntries(context)).toHaveLength(4);
  });

  it("T4 defers on ambiguous VS Code ownership", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(4), {
      print: (message) => reports.push(message),
      readProcessList: () => gcProcessList("/Applications/Visual Studio Code.app/Contents/MacOS/Electron --profile daily")
    });
    expect(snapshotEntries(context)).toHaveLength(4);
    expect(reports.at(-1)).toContain("no attributable snapshot path");
  });

  it.each(["build", "launch"] as const)("T4 detects an unrelated concurrent dogfood %s process", (operation) => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(4), {
      print: (message) => reports.push(message),
      readProcessList: () => gcProcessList(`node --import tsx /checkout/scripts/dogfood/${operation}.ts --root /tmp/dogfood`)
    });

    expect(snapshotEntries(context)).toHaveLength(4);
    expect(reports.at(-1)).toContain("another dogfood build or launch process");
  });

  it("T4 allows GC with the current npm, shell, and Node preload build ancestry", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(4), {
      print: (message) => reports.push(message),
      readProcessList: () => gcBuildInvocationProcessList()
    });

    expect(snapshotEntries(context)).toHaveLength(3);
    expect(snapshotEntries(context)).not.toContain(`${numberedSha(1)}-darwin-${process.arch}`);
    expect(reports.at(-1)).toMatch(/kept=3 deleted=1/);
  });

  it("T4 ignores a settled session directory as live-use evidence", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    const oldSession = join(context.dogfoodRoot, "human-e2e-sessions", "settled-session");
    writeText(join(oldSession, "user-data", "settings.json"), "{}\n");
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(4), {
      print: (message) => reports.push(message),
      readProcessList: () => gcProcessList()
    });

    expect(snapshotEntries(context)).toHaveLength(3);
    expect(fs.existsSync(join(oldSession, "user-data", "settings.json"))).toBe(true);
    expect(reports.at(-1)).toMatch(/kept=3 deleted=1/);
  });

  it.each([
    "process failure",
    "empty process evidence",
    "incomplete process evidence",
    "ambiguous ancestry",
    "unavailable birthtime",
    "uncertain retention boundary",
    "invalid snapshot",
    "symlink entry",
    "temporary publication"
  ] as const)("T5 deletes nothing for %s", (failure) => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    const reports: string[] = [];
    let fileSystem = gcFixtureFileSystem();
    let readProcessList: () => string = () => gcProcessList();
    const snapshotsPath = join(context.dogfoodRoot, "snapshots");
    if (failure === "process failure") readProcessList = () => { throw new Error("ps unavailable"); };
    else if (failure === "empty process evidence") readProcessList = () => "";
    else if (failure === "incomplete process evidence") readProcessList = () => "not a process row\n";
    else if (failure === "ambiguous ancestry") readProcessList = () => `${process.pid} 999999 node scripts/dogfood/build.ts\n1 0 /sbin/launchd`;
    else if (failure === "unavailable birthtime") fileSystem = gcFixtureFileSystem(() => 0);
    else if (failure === "uncertain retention boundary") {
      fileSystem = gcFixtureFileSystem((sha) => ({
        [numberedSha(1)]: 101,
        [numberedSha(2)]: 101,
        [numberedSha(3)]: 301,
        [numberedSha(4)]: 201
      }[sha] ?? 1));
    } else if (failure === "invalid snapshot") {
      fs.writeFileSync(join(snapshotPathFor(context, `${numberedSha(1)}-darwin-${process.arch}`), "snapshot.json"), "invalid\n");
    } else if (failure === "symlink entry") {
      fs.symlinkSync(context.parent, join(snapshotsPath, "unsafe-link"), "dir");
    } else {
      fs.mkdirSync(join(snapshotsPath, ".tmp-stale"));
    }

    buildGcSnapshot(context, numberedSha(4), { fileSystem, readProcessList, print: (message) => reports.push(message) });

    expect(snapshotEntries(context)).toHaveLength(failure === "symlink entry" ? 5 : 4);
    expect(reports.at(-1)).toContain("Dogfood GC skipped:");
  });

  it("T5 skips when current.json becomes invalid after successful selection", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    const base = gcFixtureFileSystem();
    const fileSystem = new Proxy(base, {
      get(target, property) {
        if (property === "renameSync") {
          return (from: string, to: string): void => {
            fs.renameSync(from, to);
            if (to === join(context.dogfoodRoot, "current.json")) fs.writeFileSync(to, "not-json\n", "utf8");
          };
        }
        const value = Reflect.get(target, property) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      }
    }) as DogfoodFileSystem;
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(1), {
      fileSystem,
      print: (message) => reports.push(message),
      readProcessList: () => gcProcessList()
    });

    expect(snapshotEntries(context)).toHaveLength(4);
    expect(currentSelectionText(context)).toBe("not-json\n");
    expect(reports.at(-1)).toContain("Malformed current.json");
  });

  it("T5 skips when the pre-build current selection was invalid even after replacing it successfully", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 4);
    fs.writeFileSync(join(context.dogfoodRoot, "current.json"), "not-json\n", "utf8");
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(1), {
      print: (message) => reports.push(message),
      readProcessList: () => gcProcessList()
    });

    expect(snapshotEntries(context)).toHaveLength(4);
    expect(selectedIdentity(context)).toBe(`${numberedSha(1)}-darwin-${process.arch}`);
    expect(reports.at(-1)).toContain("current.json was invalid before the successful selection");
  });

  it.each(["source proof", "build", "copy", "validation", "current selection"] as const)(
    "T6 does not inspect or collect after a failed %s stage",
    (failure) => {
      const context = makeBuildContext();
      const readProcessList = vi.fn(() => gcProcessList());
      const base = gcFixtureFileSystem();
      let fileSystem = base;
      const state: GitState = { headSha: SHA_A };
      if (failure === "source proof") state.status = " M unfinished.ts";
      if (failure === "copy") fs.rmSync(join(context.repositoryPath, "vscode-extension", "dist", "webview.css"));
      if (failure === "validation") {
        fileSystem = new Proxy(base, {
          get(target, property) {
            if (property === "writeFileSync") {
              return (path: string | number, data: string | NodeJS.ArrayBufferView): void => {
                if (typeof path === "string" && path.endsWith("snapshot.json")) {
                  const metadata = JSON.parse(String(data)) as Record<string, unknown>;
                  metadata.schemaVersion = 99;
                  fs.writeFileSync(path, JSON.stringify(metadata), "utf8");
                } else {
                  fs.writeFileSync(path as string, data as string);
                }
              };
            }
            const value = Reflect.get(target, property) as unknown;
            return typeof value === "function" ? value.bind(target) : value;
          }
        }) as DogfoodFileSystem;
      }
      if (failure === "current selection") {
        fileSystem = new Proxy(base, {
          get(target, property) {
            if (property === "renameSync") {
              return (from: string, to: string): void => {
                if (to === join(context.dogfoodRoot, "current.json")) throw new Error("selection write failed");
                fs.renameSync(from, to);
              };
            }
            const value = Reflect.get(target, property) as unknown;
            return typeof value === "function" ? value.bind(target) : value;
          }
        }) as DogfoodFileSystem;
      }
      const dependencies = buildOverrides(context, state, {
        platform: "darwin",
        fileSystem,
        readProcessList,
        ...(failure === "build" ? { buildVscode: () => { throw new Error("build failed"); } } : {})
      });

      expect(() => buildDogfood(["--root", context.dogfoodRoot, "--tested-head", SHA_A], dependencies)).toThrow();
      expect(readProcessList).not.toHaveBeenCalled();
    }
  );

  it.each(["selection changes", "process evidence changes"] as const)(
    "T7 stops before removal when %s during the final recheck",
    (change) => {
      const context = makeBuildContext();
      prepareSkippedGcSnapshots(context, 5);
      const reports: string[] = [];
      let processReads = 0;
      const readProcessList = (): string => {
        processReads += 1;
        if (change === "selection changes" && processReads === 2) {
          fs.writeFileSync(join(context.dogfoodRoot, "current.json"), JSON.stringify({
            schemaVersion: 1,
            identity: `${numberedSha(4)}-darwin-${process.arch}`
          }), "utf8");
        }
        if (change === "process evidence changes" && processReads === 2) {
          const livePath = snapshotPathFor(context, `${numberedSha(1)}-darwin-${process.arch}`);
          return gcProcessList(`/Applications/Visual Studio Code.app/Contents/MacOS/Electron --extensionDevelopmentPath=${livePath}/extension`);
        }
        return gcProcessList();
      };

      buildGcSnapshot(context, numberedSha(5), { readProcessList, print: (message) => reports.push(message) });

      expect(snapshotEntries(context)).toHaveLength(5);
      expect(reports.at(-1)).toContain("Dogfood GC skipped:");
      expect(reports.at(-1)).toContain(change === "selection changes" ? "current.json changed" : "process evidence changed");
      if (change === "selection changes") expect(selectedIdentity(context)).toBe(`${numberedSha(4)}-darwin-${process.arch}`);
    }
  );

  it("T7 reports a partial cleanup and preserves the successful current selection after an I/O failure", () => {
    const context = makeBuildContext();
    prepareSkippedGcSnapshots(context, 5);
    const base = gcFixtureFileSystem();
    let removals = 0;
    const fileSystem = new Proxy(base, {
      get(target, property) {
        if (property === "rmSync") {
          return (path: string): void => {
            removals += 1;
            if (removals === 2) throw new Error("injected removal failure");
            fs.rmSync(path, { recursive: true, force: false });
          };
        }
        const value = Reflect.get(target, property) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      }
    }) as DogfoodFileSystem;
    const reports: string[] = [];

    buildGcSnapshot(context, numberedSha(5), {
      fileSystem,
      print: (message) => reports.push(message),
      readProcessList: () => gcProcessList()
    });

    expect(snapshotEntries(context)).toHaveLength(4);
    expect(snapshotEntries(context)).not.toContain(`${numberedSha(1)}-darwin-${process.arch}`);
    expect(snapshotEntries(context)).toContain(`${numberedSha(2)}-darwin-${process.arch}`);
    expect(selectedIdentity(context)).toBe(`${numberedSha(5)}-darwin-${process.arch}`);
    expect(reports.at(-1)).toContain("Dogfood GC partial cleanup: kept=4 deleted=1");
    expect(reports.at(-1)).toContain("injected removal failure");
  });

  it("T8 launches the validator-selected extension and evaluator paths", async () => {
    const context = makeBuildContext();
    const metadata = buildGcSnapshot(context, SHA_A);
    const capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};
    const exitCode = await launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      platform: "darwin",
      spawn: failingOrSuccessfulSpawn(capture)
    }));

    expect(exitCode).toBe(0);
    expect(capture.args).toContain(`--extensionDevelopmentPath=${join(snapshotPathFor(context, metadata.identity), "extension")}`);
    expect(capture.options?.env.NUINUICAD_RUST_EVALUATION_BINARY)
      .toBe(join(snapshotPathFor(context, metadata.identity), ...metadata.evaluatorPath.split("/")));
  });

  it("T9 skips automatically on non-macOS without querying or deleting snapshots", () => {
    const context = makeBuildContext();
    const readProcessList = vi.fn(() => { throw new Error("process query must not run"); });
    const reports: string[] = [];
    for (let number = 1; number <= 4; number += 1) {
      const sha = numberedSha(number);
      buildDogfood(["--root", context.dogfoodRoot, "--tested-head", sha], buildOverrides(context, { headSha: sha }, {
        platform: "linux",
        readProcessList,
        print: (message) => reports.push(message)
      }));
    }

    expect(snapshotEntries(context)).toHaveLength(4);
    expect(readProcessList).not.toHaveBeenCalled();
    expect(reports.at(-1)).toContain("supported only on macOS");
  });
});

describe("dogfood launcher validation and runtime boundary", () => {
  const code = "/Applications/Visual Studio Code.app/Contents/MacOS/Code";

  const macProcesses = (...rows: [string, ...string[]][]): DogfoodDependencyOverrides => ({
    readMacExecutables: () => rows.map(([path], i) => `${i + 100} 1 ${path}`).join("\n"),
    readMacArguments: (pid) => rows[pid - 100].slice(1)
  });

  it("stops before CLI handoff when the daily Mac host would restore another extension on Open Folder", async () => {
    const context = makeBuildContext();
    const old = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const current = buildSelectedSnapshotForPlatform(context, SHA_B, "darwin");
    const selection = currentSelectionText(context);
    const spawn = vi.fn(failingOrSuccessfulSpawn({}));
    const before = join(snapshotPathFor(context, old.identity), "extension");
    const after = join(snapshotPathFor(context, current.identity), "extension");
    for (const [args, flags] of [
      [[], [`--extensionDevelopmentPath=${before}`, "/Volumes/Git/patterns"]],
      [[], [`--user-data-dir=${context.parent}/Library/Application Support/Code`, `--extensionDevelopmentPath=${before}`]],
      [["--tested-sha", SHA_A], ["--extensionDevelopmentPath", after]],
      [[], [`--extensionDevelopmentPath=${after}-other`]],
      [[], [`--extensionDevelopmentPath=${before}`, `--extensionDevelopmentPath=${after}`]]
    ] as const) {
      await expect(launchDogfood(["--root", context.dogfoodRoot, ...args], launchOverrides(context, {
        platform: "darwin", spawn,
        ...macProcesses([code, "--new-window", ...flags])
      }))).rejects.toThrow(/異なる拡張機能パス.*⌘Q.*dogfood:launch/);
    }
    expect(spawn).not.toHaveBeenCalled();
    expect(currentSelectionText(context)).toBe(selection);
  });

  it.each([
    ["equivalent user directory", code, "old", "/.", true],
    ["other user directory with spaces", code, "old", " Test", false],
    ["other extension with spaces", code, " old", "", true],
    ["equivalent extension path", code, "/.", "", false],
    ["install directory with a hyphen", "/Volumes/Workspace - Dev" + code, "old", "", true]
  ] as const)("distinguishes %s", async (_case, executable, suffix, profileSuffix, conflict) => {
    const context = makeBuildContext();
    const current = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const extension = join(snapshotPathFor(context, current.identity), "extension");
    const args = [`--extensionDevelopmentPath=${extension}${suffix}`];
    if (profileSuffix) args.push(`--user-data-dir=${context.parent}/Library/Application Support/Code${profileSuffix}`);
    const spawn = vi.fn(failingOrSuccessfulSpawn({}));
    const launched = launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      platform: "darwin", spawn, ...macProcesses([executable, ...args])
    }));
    if (conflict) await expect(launched).rejects.toThrow(/異なる拡張機能パス.*⌘Q/);
    else await expect(launched).resolves.toBe(0);
    expect(spawn).toHaveBeenCalledTimes(conflict ? 0 : 1);
  });

  it("allows the same snapshot, ordinary Code and independent user data without changing daily profile arguments", async () => {
    const context = makeBuildContext();
    const current = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const extension = join(snapshotPathFor(context, current.identity), "extension");
    const capture: { args?: string[] } = {};
    await launchDogfood(["--root", context.dogfoodRoot, "workspace with spaces"], launchOverrides(context, {
      platform: "darwin", spawn: failingOrSuccessfulSpawn(capture),
      ...macProcesses(
        [code, "--new-window", `--extensionDevelopmentPath=${extension}`, "/Volumes/Git/old"],
        [code, "--new-window"],
        [code, "--user-data-dir", "/tmp/runner", "--extensionDevelopmentPath", "/another/extension"],
        [code, "--extensionDevelopmentPath=/old/extension", "--user-data-dir=/private/tmp/nui-session/u"],
        [code, `--user-data-dir=${context.parent}/Library/Application Support/Code/testing`, "--extensionDevelopmentPath=/other"],
        [code, "--", "--extensionDevelopmentPath=/old/extension"],
        ["/bin/zsh", "-c", `${code} --extensionDevelopmentPath=/old/extension`],
        ["/bin/sh", "-c", "code --extensionDevelopmentPath=/old/extension"]
      )
    }));
    expect(capture.args).toEqual(["--new-window", `--extensionDevelopmentPath=${extension}`, "workspace with spaces"]);
  });

  it.runIf(process.platform === "darwin").each([
    ["different extension", " old", "/.", true],
    ["same extension", "/.", "", false],
    ["separate user directory", " old", " Test", false]
  ] as const)("reads separate macOS arguments from a non-GUI test process: %s", async (_case, suffix, profileSuffix, conflict) => {
    const context = makeBuildContext();
    const current = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const extension = join(snapshotPathFor(context, current.identity), "extension");
    const child = spawn("/bin/sh", ["-c", "read -r line", "sh", "--extensionDevelopmentPath", extension + suffix,
      `--user-data-dir=${context.parent}/Library/Application Support/Code${profileSuffix}`]);
    const closed = new Promise<void>((done) => child.once("close", () => done()));
    try {
      await new Promise<void>((ready, fail) => child.once("spawn", ready).once("error", fail));
      const spawnHost = vi.fn(failingOrSuccessfulSpawn({}));
      const launched = launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
        platform: "darwin", spawn: spawnHost, readMacExecutables: () => `${child.pid} ${process.pid} ${code}`
      }));
      if (conflict) {
        await expect(launched).rejects.toThrow(`異なる拡張機能パスで起動した VS Code (PID ${child.pid})`);
      } else {
        await expect(launched).resolves.toBe(0);
      }
      expect(spawnHost).toHaveBeenCalledTimes(conflict ? 0 : 1);
    } finally {
      child.stdin.end();
      await closed;
    }
  });

  it("does not guess when Mac process inspection fails", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const spawn = vi.fn(failingOrSuccessfulSpawn({}));
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      platform: "darwin", spawn, readMacExecutables: () => { throw new Error("ps failed"); }
    }))).rejects.toThrow(/ps failed/);
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      platform: "darwin", spawn, ...macProcesses([code]),
      readMacArguments: () => { throw new Error("argv unavailable"); }
    }))).rejects.toThrow(/argv unavailable/);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("rejects malformed option-valued roots before snapshot lookup, profile creation, or spawn", async () => {
    const fileSystem = {
      lstatSync: vi.fn(),
      mkdirSync: vi.fn(),
      mkdtempSync: vi.fn()
    } as unknown as DogfoodFileSystem;
    const validateMacApplication = vi.fn(async () => ({ executablePath: "/unused/Code", cliPath: "/unused/code" }));
    const spawn = vi.fn();
    const cases: Array<{ argv: string[]; message: string }> = [
      { argv: ["--root", "--tested-sha", SHA_A, "--isolated", "/tmp/pattern.nui"], message: "Missing path after --root" },
      { argv: ["--root", "--isolated", "--tested-sha", SHA_A, "/tmp/pattern.nui"], message: "Missing path after --root" },
      { argv: ["--root", "--locale", "ja"], message: "Missing path after --root" },
      { argv: ["--root", "--surprise"], message: "Missing path after --root" },
      { argv: ["--tested-sha", SHA_A, "--isolated", "--surprise"], message: "Unknown dogfood:launch option" }
    ];

    for (const { argv, message } of cases) {
      await expect(launchDogfood(argv, {
        fileSystem,
        platform: "darwin",
        validateMacApplication,
        spawn: spawn as unknown as DogfoodDependencies["spawn"]
      })).rejects.toThrow(message);
    }

    expect(fileSystem.lstatSync).not.toHaveBeenCalled();
    expect(fileSystem.mkdirSync).not.toHaveBeenCalled();
    expect(fileSystem.mkdtempSync).not.toHaveBeenCalled();
    expect(validateMacApplication).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("launches the exact tested snapshot without reading or changing current.json", async () => {
    const context = makeBuildContext();
    const testedSnapshot = buildSelectedSnapshot(context, SHA_A);
    buildSelectedSnapshot(context, SHA_B);
    const currentPath = join(context.dogfoodRoot, "current.json");
    const previousSelection = currentSelectionText(context);
    let currentAccesses = 0;
    const base = fs as unknown as DogfoodFileSystem;
    const fileSystem = new Proxy(base, {
      get(target, property) {
        const value = Reflect.get(target, property) as unknown;
        if (typeof value !== "function") return value;
        return (...args: unknown[]): unknown => {
          if (args.some((argument) => typeof argument === "string" && resolve(argument) === currentPath)) {
            currentAccesses += 1;
            throw new Error("tested-sha launch must not access current.json");
          }
          return value.apply(target, args);
        };
      }
    }) as DogfoodFileSystem;
    const capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};

    await launchDogfood(["--root", context.dogfoodRoot, "--tested-sha", SHA_A], launchOverrides(context, {
      fileSystem,
      spawn: failingOrSuccessfulSpawn(capture)
    }));

    expect(capture.args?.[1]).toBe(`--extensionDevelopmentPath=${resolve(snapshotPathFor(context, testedSnapshot.identity), "extension")}`);
    expect(currentAccesses).toBe(0);
    expect(currentSelectionText(context)).toBe(previousSelection);
  });

  it.each(["missing", "corrupt"] as const)("leaves a %s current.json untouched during exact-SHA launch", async (selectionState) => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context, SHA_A);
    const currentPath = join(context.dogfoodRoot, "current.json");
    if (selectionState === "missing") fs.rmSync(currentPath);
    else fs.writeFileSync(currentPath, "not-json\n", "utf8");
    const previousSelection = fs.existsSync(currentPath) ? fs.readFileSync(currentPath, "utf8") : undefined;
    const capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};

    await launchDogfood(["--root", context.dogfoodRoot, "--tested-sha", SHA_A], launchOverrides(context, {
      spawn: failingOrSuccessfulSpawn(capture)
    }));

    expect(capture.args?.[1]).toBe(`--extensionDevelopmentPath=${resolve(snapshotPathFor(context, metadata.identity), "extension")}`);
    expect(fs.existsSync(currentPath)).toBe(selectionState === "corrupt");
    if (previousSelection !== undefined) expect(fs.readFileSync(currentPath, "utf8")).toBe(previousSelection);
  });

  it("rejects a platform mismatch before spawning VS Code", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context);
    const spawn = vi.fn();
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      platform: process.platform === "win32" ? "linux" : "win32",
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("Snapshot platform mismatch");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("rejects an architecture mismatch before spawning VS Code", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context);
    const spawn = vi.fn();
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      architecture: `${process.arch}-other`,
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("Snapshot architecture mismatch");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("rejects malformed metadata before spawning VS Code", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    fs.writeFileSync(join(snapshotPathFor(context, metadata.identity), "snapshot.json"), "{\"schemaVersion\":999}\n", "utf8");
    const spawn = vi.fn();
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("unsupported or missing field");
    expect(spawn).not.toHaveBeenCalled();

    const currentContext = makeBuildContext();
    buildSelectedSnapshot(currentContext);
    fs.writeFileSync(join(currentContext.dogfoodRoot, "current.json"), "not-json\n", "utf8");
    const currentSpawn = vi.fn();
    await expect(launchDogfood(["--root", currentContext.dogfoodRoot], launchOverrides(currentContext, {
      spawn: currentSpawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("Malformed current.json");
    expect(currentSpawn).not.toHaveBeenCalled();
  });

  it("rejects missing runtime files and missing manifest entries before spawning", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    const missingSpawn = vi.fn();
    fs.rmSync(join(snapshotPath, "extension", "dist", "webview.css"));
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      spawn: missingSpawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("runtime file set differs");
    expect(missingSpawn).not.toHaveBeenCalled();

    const second = makeBuildContext();
    const secondMetadata = buildSelectedSnapshot(second);
    const secondSnapshotPath = snapshotPathFor(second, secondMetadata.identity);
    const alteredManifest = { ...secondMetadata.files };
    delete alteredManifest["extension/dist/webview.css"];
    fs.writeFileSync(join(secondSnapshotPath, "snapshot.json"), JSON.stringify({ ...secondMetadata, files: alteredManifest }, null, 2), "utf8");
    const missingManifestSpawn = vi.fn();
    await expect(launchDogfood(["--root", second.dogfoodRoot], launchOverrides(second, {
      spawn: missingManifestSpawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("missing required runtime file: extension/dist/webview.css");
    expect(missingManifestSpawn).not.toHaveBeenCalled();
  });

  it("rejects content hash corruption and an unusable evaluator before spawning", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    fs.appendFileSync(join(snapshotPath, "extension", "dist", "extension.js"), "corrupt");
    const hashSpawn = vi.fn();
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      spawn: hashSpawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("content hash mismatch");
    expect(hashSpawn).not.toHaveBeenCalled();

    const second = makeBuildContext();
    const secondMetadata = buildSelectedSnapshot(second);
    const evaluatorPath = join(snapshotPathFor(second, secondMetadata.identity), ...secondMetadata.evaluatorPath.split("/"));
    fs.rmSync(evaluatorPath);
    const evaluatorSpawn = vi.fn();
    await expect(launchDogfood(["--root", second.dogfoodRoot], launchOverrides(second, {
      spawn: evaluatorSpawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("runtime file set differs");
    expect(evaluatorSpawn).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("rejects a non-executable evaluator before spawning VS Code", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const evaluatorPath = join(snapshotPathFor(context, metadata.identity), ...metadata.evaluatorPath.split("/"));
    fs.chmodSync(evaluatorPath, 0o644);
    const spawn = vi.fn();
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("not executable");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("launches a zero-target new window with only snapshot runtime paths", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshot(context);
    const capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};
    const messages: string[] = [];
    const environment: NodeJS.ProcessEnv = {
      NUINUICAD_VSCODE_CLI: "/custom/code",
      ELECTRON_RUN_AS_NODE: "ordinary-electron",
      VSCODE_IPC_HOOK_CLI: "ordinary-ipc-cli",
      VSCODE_IPC_HOOK: "ordinary-ipc",
      VSCODE_PORTABLE: "/ordinary/portable",
      VSCODE_DEV: "/ordinary/dev",
      KEEP_ME: "yes"
    };
    const originalEnvironment = { ...environment };
    const originalProcessEnvironment = { ...process.env };
    const result = await launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      environment,
      spawn: failingOrSuccessfulSpawn(capture, 0),
      print: (message) => messages.push(message)
    }));

    expect(result).toBe(0);
    expect(capture.command).toBe("/custom/code");
    expect(capture.args).toEqual([
      "--new-window",
      `--extensionDevelopmentPath=${resolve(snapshotPathFor(context, metadata.identity), "extension")}`
    ]);
    expect(capture.options?.env).toEqual({
      ...originalEnvironment,
      NUINUICAD_RUST_EVALUATION_BINARY: resolve(snapshotPathFor(context, metadata.identity), ...metadata.evaluatorPath.split("/"))
    });
    expect(capture.options?.env?.NUINUICAD_RUST_EVALUATION_BINARY).not.toContain(context.repositoryPath);
    expect(capture.options?.stdio).toBe("inherit");
    expect(environment).toEqual(originalEnvironment);
    expect(process.env).toEqual(originalProcessEnvironment);
    expect(messages).toEqual([
      `Dogfood SHA: ${metadata.gitSha}`,
      `Snapshot: ${resolve(snapshotPathFor(context, metadata.identity))}`
    ]);
  });

  it("forwards exactly one external file or workspace target as the final argument", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context);
    const capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};
    await launchDogfood(["--root", context.dogfoodRoot, "workspace with spaces"], launchOverrides(context, {
      spawn: failingOrSuccessfulSpawn(capture)
    }));
    expect(capture.args?.at(-1)).toBe("workspace with spaces");
    expect(capture.args).toHaveLength(3);
  });

  it("launches exact tested snapshots in fresh isolated macOS profiles", async () => {
    const context = makeBuildContext();
    context.dogfoodRoot = join(context.parent, `${"裁断パターン".repeat(12)}-dogfood`);
    const metadata = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "外部 fixtures with spaces", "身頃.nui");
    writeText(fixture, "nui 1\n");
    const inheritedLongPath = join(context.parent, `tmp-${"a".repeat(60)}`, `runtime-${"b".repeat(60)}`);
    fs.mkdirSync(inheritedLongPath, { recursive: true });
    expect(Buffer.byteLength(context.dogfoodRoot, "utf8")).toBeGreaterThan(103);
    expect(Buffer.byteLength(inheritedLongPath, "utf8")).toBeGreaterThan(103);
    const currentBefore = currentSelectionText(context);
    const snapshotMetadataPath = join(snapshotPathFor(context, metadata.identity), "snapshot.json");
    const originalSnapshotMetadata = fs.readFileSync(snapshotMetadataPath, "utf8");
    const fileSystem = createShortSessionTestFileSystem(context);
    const environment: NodeJS.ProcessEnv = {
      NUINUICAD_VSCODE_CLI: "/ignored/daily-code",
      KEEP_ME: "yes",
      TMPDIR: inheritedLongPath,
      XDG_RUNTIME_DIR: inheritedLongPath
    };
    const originalEnvironment = { ...environment };
    const originalProcessEnvironment = { ...process.env };
    const validations = vi.fn(async (appPath: string) => {
      expect(appPath).toBe("/Applications/Visual Studio Code.app");
      return application;
    });
    const executeFile = vi.fn(async () => ({ stdout: "", stderr: "" }));
    const captures: Array<{ command?: string; args?: string[]; options?: DogfoodSpawnOptions }> = [];
    const messages: string[][] = [];

    for (let index = 0; index < 2; index += 1) {
      const capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};
      const output: string[] = [];
      await launchDogfood([
        "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", fixture
      ], launchOverrides(context, {
        fileSystem,
        platform: "darwin",
        environment,
        validateMacApplication: validations,
        readMacExecutables: () => { throw new Error("isolated launch must not inspect daily Code"); },
        executeFile,
        spawn: failingOrSuccessfulSpawn(capture),
        print: (message) => output.push(message)
      }));
      captures.push(capture);
      messages.push(output);
    }

    const isolatedRoots = captures.map((capture) => {
      expect(capture.command).toBe(application.executablePath);
      const args = capture.args ?? [];
      const userData = args.find((argument) => argument.startsWith("--user-data-dir="))?.slice("--user-data-dir=".length);
      const extensions = args.find((argument) => argument.startsWith("--extensions-dir="))?.slice("--extensions-dir=".length);
      expect(userData).toBeDefined();
      expect(extensions).toBeDefined();
      const isolatedRoot = posix.dirname(userData!);
      expect(isolatedRoot.startsWith("/private/tmp/nui-")).toBe(true);
      expect(fs.statSync(resolveTestSessionPath(isolatedRoot)).mode & 0o7777).toBe(0o700);
      expect(fs.existsSync(resolveTestSessionPath(userData!))).toBe(true);
      expect(fs.existsSync(resolveTestSessionPath(extensions!))).toBe(true);
      const temporaryPath = posix.join(isolatedRoot, "t");
      expect(userData).toBe(posix.join(isolatedRoot, "u"));
      expect(extensions).toBe(posix.join(isolatedRoot, "e"));
      expect(fs.existsSync(resolveTestSessionPath(temporaryPath))).toBe(true);
      expect(JSON.parse(fs.readFileSync(resolveTestSessionPath(posix.join(userData!, "User", "settings.json")), "utf8"))).toEqual({
        "editor.wordBasedSuggestions": "off",
        "editor.inlineSuggest.enabled": false,
        "editor.quickSuggestions": false,
        "editor.snippetSuggestions": "none"
      });
      const resolvedUserData = fileSystem.realpathSync(userData!);
      const resolvedTemporary = fileSystem.realpathSync(temporaryPath);
      const representativeSockets = [
        posix.resolve(userData!, "1.14-main.sock"),
        posix.resolve(temporaryPath, "vscode-ipc-00000000-0000-4000-8000-000000000000.sock"),
        posix.resolve(resolvedUserData, "1.14-main.sock"),
        posix.resolve(resolvedTemporary, "vscode-ipc-00000000-0000-4000-8000-000000000000.sock")
      ];
      expect(representativeSockets.map((path) => Buffer.byteLength(path, "utf8")).every((length) => length <= 103)).toBe(true);
      expect(args).toEqual([
        "--new-window",
        `--extensionDevelopmentPath=${resolve(snapshotPathFor(context, metadata.identity), "extension")}`,
        `--user-data-dir=${userData}`,
        `--extensions-dir=${extensions}`,
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-workspace-trust",
        fixture
      ]);
      expect(capture.options?.env).toEqual({
        NUINUICAD_VSCODE_CLI: "/ignored/daily-code",
        KEEP_ME: "yes",
        TMPDIR: temporaryPath,
        XDG_RUNTIME_DIR: temporaryPath,
        NUINUICAD_RUST_EVALUATION_BINARY: resolve(snapshotPathFor(context, metadata.identity), ...metadata.evaluatorPath.split("/"))
      });
      expect(capture.options?.stdio).toBe("inherit");
      return isolatedRoot;
    });

    expect(new Set(isolatedRoots).size).toBe(2);
    expect(validations).toHaveBeenCalledTimes(2);
    expect(executeFile).not.toHaveBeenCalled();
    for (let index = 0; index < captures.length; index += 1) {
      expect(messages[index]).toEqual(expect.arrayContaining([
        `Dogfood SHA: ${SHA_A}`,
        `Snapshot: ${resolve(snapshotPathFor(context, metadata.identity))}`,
        `Isolated root: ${isolatedRoots[index]}`
      ]));
    }
    expect(currentSelectionText(context)).toBe(currentBefore);
    expect(fs.readFileSync(snapshotMetadataPath, "utf8")).toBe(originalSnapshotMetadata);
    expect(environment).toEqual(originalEnvironment);
    expect(process.env).toEqual(originalProcessEnvironment);
  });

  it.skipIf(process.platform !== "darwin")("rejects an over-budget multibyte short session before Japanese CLI or GUI launch", async () => {
    const context = makeBuildContext();
    context.dogfoodRoot = join(context.parent, `${"裁断パターン".repeat(12)}-dogfood`);
    buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "external fixture.nui");
    writeText(fixture, "nui 1\n");
    const virtualSessionName = `nui-${"長".repeat(40)}`;
    const fileSystem = createShortSessionTestFileSystem(context, fs as unknown as DogfoodFileSystem, { virtualSessionName });
    const messages: string[] = [];
    const allocationsBefore = allocatedSessionRoots.length;
    const executeFile = vi.fn(async (_command: string, args: string[]) => {
      if (args.includes("--list-extensions")) {
        writeJapaneseLanguagePackMetadata(
          launchDirectoryArgument(args, "--user-data-dir"),
          launchDirectoryArgument(args, "--extensions-dir")
        );
        return { stdout: "MS-CEINTL.vscode-language-pack-ja@1.0.0\n", stderr: "" };
      }
      return { stdout: "", stderr: "" };
    });
    const spawn = vi.fn(() => { throw new Error("GUI spawn reached after over-budget profile allocation"); });

    const outcome = await launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
    ], launchOverrides(context, {
      fileSystem,
      platform: "darwin",
      validateMacApplication: async () => application,
      executeFile,
      spawn: spawn as unknown as DogfoodDependencies["spawn"],
      print: (message) => messages.push(message)
    })).then(
      () => undefined,
      (error: unknown) => error
    );

    const allocatedRoot = allocatedSessionRoots[allocationsBefore];
    expect(allocatedRoot).toBeDefined();
    expect(allocatedRoot).toContain("長".repeat(40));
    const representativeSocketPath = posix.resolve(posix.join(allocatedRoot!, "u"), "1.14-main.sock");
    expect(Buffer.byteLength(representativeSocketPath, "utf8")).toBeGreaterThan(103);
    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toMatch(/socket path exceeds the macOS 103-byte limit \(lexical path is \d+ bytes\)/);
    expect((outcome as Error).message).toContain(allocatedRoot!);
    expect(messages).toContain(`Isolated root: ${allocatedRoot}`);
    expect(fs.existsSync(resolveTestSessionPath(allocatedRoot!))).toBe(true);
    expect(executeFile).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each(["symlink", "insecure permissions", "wrong owner"] as const)(
    "rejects an unsafe short session parent (%s) before allocating a profile or launching setup",
    async (failure) => {
      const context = makeBuildContext();
      buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
      const application = makeMacApplicationFixture(context.parent);
      const fixture = join(context.parent, "external.nui");
      writeText(fixture, "nui 1\n");
      const symlink = join(context.parent, "unsafe-short-session-parent");
      fs.symlinkSync(context.parent, symlink, "dir");
      const symlinkStat = fs.lstatSync(symlink);
      const fileSystem = createShortSessionTestFileSystem(context, fs as unknown as DogfoodFileSystem, {
        parentStat: (stat) => new Proxy(stat, {
          get(target, property, receiver) {
            if (failure === "symlink" && property === "isSymbolicLink") return () => true;
            if (failure === "insecure permissions" && property === "mode") {
              return ((Reflect.get(target, "mode", target) as number) & ~0o7777) | 0o777;
            }
            if (failure === "wrong owner" && property === "uid") return (process.getuid?.() ?? 1) + 1;
            if (failure === "symlink" && property === "isDirectory") return symlinkStat.isDirectory.bind(symlinkStat);
            return Reflect.get(target, property, receiver) as unknown;
          }
        })
      });
      const executeFile = vi.fn(async () => ({ stdout: "", stderr: "" }));
      const spawn = vi.fn();
      const allocationsBefore = allocatedSessionRoots.length;

      await expect(launchDogfood([
        "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
      ], launchOverrides(context, {
        fileSystem,
        platform: "darwin",
        validateMacApplication: async () => application,
        executeFile,
        spawn: spawn as unknown as DogfoodDependencies["spawn"]
      }))).rejects.toThrow(/safe short macOS session under \/private\/tmp/);

      expect(allocatedSessionRoots).toHaveLength(allocationsBefore);
      expect(executeFile).not.toHaveBeenCalled();
      expect(spawn).not.toHaveBeenCalled();
    }
  );

  it.each(["symlink", "insecure permissions", "wrong owner"] as const)(
    "reports and retains an allocated profile after unsafe session validation (%s)",
    async (failure) => {
      const context = makeBuildContext();
      buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
      const application = makeMacApplicationFixture(context.parent);
      const fixture = join(context.parent, "external.nui");
      writeText(fixture, "nui 1\n");
      const fileSystem = createShortSessionTestFileSystem(context, fs as unknown as DogfoodFileSystem, {
        sessionStat: (_path, stat) => new Proxy(stat, {
          get(target, property, receiver) {
            if (failure === "symlink" && property === "isSymbolicLink") return () => true;
            if (failure === "insecure permissions" && property === "mode") {
              return ((Reflect.get(target, "mode", target) as number) & ~0o7777) | 0o755;
            }
            if (failure === "wrong owner" && property === "uid") return (process.getuid?.() ?? 1) + 1;
            return Reflect.get(target, property, receiver) as unknown;
          }
        })
      });
      const messages: string[] = [];
      const executeFile = vi.fn(async () => ({ stdout: "", stderr: "" }));
      const spawn = vi.fn();
      const allocationsBefore = allocatedSessionRoots.length;

      const launch = launchDogfood([
        "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
      ], launchOverrides(context, {
        fileSystem,
        platform: "darwin",
        validateMacApplication: async () => application,
        executeFile,
        spawn: spawn as unknown as DogfoodDependencies["spawn"],
        print: (message) => messages.push(message)
      }));
      const outcome = await launch.then(
        () => undefined,
        (error: unknown) => error
      );

      const allocatedRoot = allocatedSessionRoots[allocationsBefore];
      expect(outcome).toBeInstanceOf(Error);
      expect(allocatedRoot).toBeDefined();
      expect(messages).toContain(`Isolated root: ${allocatedRoot}`);
      expect((outcome as Error).message).toContain(allocatedRoot);
      expect(fs.existsSync(resolveTestSessionPath(allocatedRoot!))).toBe(true);
      expect(executeFile).not.toHaveBeenCalled();
      expect(spawn).not.toHaveBeenCalled();
    }
  );

  it("installs and verifies Japanese language support in the same isolated profile", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "fixtures", "sleeve.nui");
    writeText(fixture, "nui 1\n");
    const inheritedLongPath = join(context.parent, `tmp-${"c".repeat(60)}`, `runtime-${"d".repeat(60)}`);
    fs.mkdirSync(inheritedLongPath, { recursive: true });
    expect(Buffer.byteLength(inheritedLongPath, "utf8")).toBeGreaterThan(103);
    const calls: Array<{ command: string; args: string[]; options?: DogfoodExecFileOptions }> = [];
    let languagePackMetadataPath = "";
    const executeFile = vi.fn(async (command: string, args: string[], options?: DogfoodExecFileOptions) => {
      calls.push({ command, args, options });
      if (args.includes("--list-extensions")) {
        languagePackMetadataPath = writeJapaneseLanguagePackMetadata(
          launchDirectoryArgument(args, "--user-data-dir"),
          launchDirectoryArgument(args, "--extensions-dir")
        );
        return { stdout: "ms-ceintl.VSCODE-LANGUAGE-PACK-JA@1.0.0\n", stderr: "" };
      }
      return { stdout: "", stderr: "" };
    });
    const capture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};
    const spawn = vi.fn(failingOrSuccessfulSpawn(capture, 23));
    const messages: string[] = [];
    const environment: NodeJS.ProcessEnv = {
      NUINUICAD_VSCODE_CLI: "/ignored/daily-code",
      ELECTRON_RUN_AS_NODE: "inherited-electron",
      VSCODE_IPC_HOOK_CLI: "inherited-ipc-cli",
      VSCODE_IPC_HOOK: "inherited-ipc",
      VSCODE_PORTABLE: "/inherited/portable",
      VSCODE_DEV: "/inherited/dev",
      KEEP_ME: "yes",
      TMPDIR: inheritedLongPath,
      XDG_RUNTIME_DIR: inheritedLongPath,
      PATH: "/usr/bin:/bin"
    };
    const originalEnvironment = { ...environment };
    const originalProcessEnvironment = { ...process.env };
    const sanitizedEnvironment = {
      NUINUICAD_VSCODE_CLI: "/ignored/daily-code",
      KEEP_ME: "yes",
      PATH: "/usr/bin:/bin"
    };

    const result = await launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
    ], launchOverrides(context, {
      platform: "darwin",
      environment,
      validateMacApplication: async () => application,
      executeFile,
      spawn,
      print: (message) => messages.push(message)
    }));

    expect(calls).toHaveLength(2);
    expect(result).toBe(23);
    expect(calls.map(({ command }) => command)).toEqual([application.cliPath, application.cliPath]);
    const userDataArguments = calls[0]?.args.slice(0, 2);
    expect(calls[0]?.args).toEqual([
      ...(userDataArguments ?? []), "--install-extension", "MS-CEINTL.vscode-language-pack-ja"
    ]);
    expect(calls[1]?.args).toEqual([...(userDataArguments ?? []), "--list-extensions", "--show-versions"]);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(languagePackMetadataPath)).toBe(true);
    const userDataPath = launchDirectoryArgument(calls[0]?.args ?? [], "--user-data-dir");
    const temporaryPath = posix.join(posix.dirname(userDataPath), "t");
    const expectedChildEnvironment = {
      ...sanitizedEnvironment,
      TMPDIR: temporaryPath,
      XDG_RUNTIME_DIR: temporaryPath,
      NUINUICAD_RUST_EVALUATION_BINARY: resolve(snapshotPathFor(context, metadata.identity), ...metadata.evaluatorPath.split("/"))
    };
    expect(calls.map(({ options }) => options?.env)).toEqual([
      expectedChildEnvironment,
      expectedChildEnvironment
    ]);
    expect(capture.command).toBe(application.executablePath);
    expect(capture.args).toContain("--locale=ja");
    expect(capture.args?.at(-1)).toBe(fixture);
    expect(capture.args?.[0]).toBe("--new-window");
    expect(capture.options?.env).toEqual(expectedChildEnvironment);
    for (const variable of [
      "ELECTRON_RUN_AS_NODE",
      "VSCODE_IPC_HOOK_CLI",
      "VSCODE_IPC_HOOK",
      "VSCODE_PORTABLE",
      "VSCODE_DEV"
    ]) {
      expect(capture.options?.env).not.toHaveProperty(variable);
    }
    expect(environment).toEqual(originalEnvironment);
    expect(process.env).toEqual(originalProcessEnvironment);
    expect(messages.some((message) => message.includes("preparation only"))).toBe(false);
  });

  it("prepares missing Japanese locale metadata, waits for the first exit, then relaunches once identically", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "fixture.nui");
    writeText(fixture, "nui 1\n");
    const inheritedLongPath = join(context.parent, `tmp-${"e".repeat(60)}`, `runtime-${"f".repeat(60)}`);
    fs.mkdirSync(inheritedLongPath, { recursive: true });
    const currentPath = join(context.dogfoodRoot, "current.json");
    fs.writeFileSync(currentPath, "not-json\n", "utf8");
    const unchangedCurrent = fs.readFileSync(currentPath, "utf8");
    const cliCalls: Array<{ args: string[]; options?: DogfoodExecFileOptions }> = [];
    const executeFile = vi.fn(async (_command: string, args: string[], options?: DogfoodExecFileOptions) => {
      cliCalls.push({ args, options });
      return { stdout: "MS-CEINTL.vscode-language-pack-ja@1.0.0\n", stderr: "" };
    });
    const controlled = createControlledSpawn();
    const messages: string[] = [];
    const forbiddenWrites: string[] = [];
    const environment: NodeJS.ProcessEnv = {
      KEEP_ME: "yes",
      TMPDIR: inheritedLongPath,
      XDG_RUNTIME_DIR: inheritedLongPath,
      ELECTRON_RUN_AS_NODE: "remove-me"
    };
    const originalEnvironment = { ...environment };
    const originalProcessEnvironment = { ...process.env };
    const fileSystem = new Proxy(fs as unknown as DogfoodFileSystem, {
      get(target, property) {
        const value = Reflect.get(target, property) as unknown;
        if (property === "writeFileSync" && typeof value === "function") {
          return (...args: unknown[]): unknown => {
            const path = typeof args[0] === "string" ? args[0] : "";
            if (path.endsWith("languagepacks.json") || /[\\/]clp[\\/]/.test(path)) forbiddenWrites.push(path);
            return value.apply(target, args);
          };
        }
        return value;
      }
    }) as DogfoodFileSystem;

    const launchPromise = launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
    ], launchOverrides(context, {
      fileSystem,
      platform: "darwin",
      environment,
      validateMacApplication: async () => application,
      executeFile,
      spawn: controlled.spawn,
      print: (message) => messages.push(message)
    }));
    const settledLaunch = launchPromise.then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    await controlled.waitForCall(1);

    expect(controlled.calls).toHaveLength(1);
    expect(messages.some((message) => message.includes("preparation only"))).toBe(true);
    expect(executeFile).toHaveBeenCalledTimes(2);
    const firstCall = controlled.calls[0];
    expect(firstCall).toBeDefined();
    writeJapaneseLanguagePackMetadata(
      launchDirectoryArgument(firstCall!.args, "--user-data-dir"),
      launchDirectoryArgument(firstCall!.args, "--extensions-dir")
    );
    controlled.children[0]?.emit("exit", 0, null);
    controlled.children[0]?.emit("close", 0, null);
    await controlled.waitForCall(2);

    expect(controlled.calls).toHaveLength(2);
    expect(controlled.calls[1]).toEqual(firstCall);
    expect(cliCalls).toHaveLength(2);
    expect(executeFile).toHaveBeenCalledTimes(2);
    controlled.children[1]?.emit("exit", 23, null);
    controlled.children[1]?.emit("close", 23, null);

    await expect(settledLaunch).resolves.toEqual({ value: 23 });
    expect(controlled.calls[0]?.command).toBe(application.executablePath);
    expect(controlled.calls[0]?.args).toContain(`--extensionDevelopmentPath=${resolve(snapshotPathFor(context, metadata.identity), "extension")}`);
    expect(controlled.calls[0]?.args.at(-1)).toBe(fixture);
    expect(controlled.calls[0]?.options.env.NUINUICAD_RUST_EVALUATION_BINARY)
      .toBe(resolve(snapshotPathFor(context, metadata.identity), ...metadata.evaluatorPath.split("/")));
    const userDataPath = launchDirectoryArgument(cliCalls[0]!.args, "--user-data-dir");
    const extensionsPath = launchDirectoryArgument(cliCalls[0]!.args, "--extensions-dir");
    const temporaryPath = posix.join(posix.dirname(userDataPath), "t");
    const environmentForAllChildren = controlled.calls[0]!.options.env;
    expect(cliCalls.map(({ args }) => args.slice(0, 2))).toEqual([
      [`--user-data-dir=${userDataPath}`, `--extensions-dir=${extensionsPath}`],
      [`--user-data-dir=${userDataPath}`, `--extensions-dir=${extensionsPath}`]
    ]);
    expect(cliCalls.map(({ options }) => options?.env)).toEqual([environmentForAllChildren, environmentForAllChildren]);
    expect(controlled.calls[1]?.options.env).toBe(environmentForAllChildren);
    expect(environmentForAllChildren).toMatchObject({
      KEEP_ME: "yes",
      TMPDIR: temporaryPath,
      XDG_RUNTIME_DIR: temporaryPath
    });
    expect(environmentForAllChildren).not.toHaveProperty("ELECTRON_RUN_AS_NODE");
    expect(forbiddenWrites).toEqual([]);
    expect(fs.readFileSync(currentPath, "utf8")).toBe(unchangedCurrent);
    expect(environment).toEqual(originalEnvironment);
    expect(process.env).toEqual(originalProcessEnvironment);
  });

  it.each([
    { label: "malformed", options: { malformed: true } },
    { label: "empty hash", options: { hash: "" } },
    { label: "unknown extension", options: { extensionId: "publisher.other-pack" } },
    { label: "missing translation file", options: { createTranslation: false } },
    { label: "outside translation path", options: { translationPath: "outside", createTranslation: true } }
  ] as const)("rejects invalid or unsafe pre-launch Japanese metadata ($label) without spawning", async ({ options }) => {
    const context = makeBuildContext();
    buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "fixture.nui");
    writeText(fixture, "nui 1\n");
    const executeFile = vi.fn(async (_command: string, args: string[]) => {
      if (args.includes("--list-extensions")) {
        const userDataPath = launchDirectoryArgument(args, "--user-data-dir");
        const extensionsPath = launchDirectoryArgument(args, "--extensions-dir");
        const fixtureOptions: JapaneseMetadataFixtureOptions = {
          ...options,
          ...(options.translationPath === "outside" ? { translationPath: join(context.parent, "outside.i18n.json") } : {})
        };
        writeJapaneseLanguagePackMetadata(userDataPath, extensionsPath, fixtureOptions);
      }
      return { stdout: "MS-CEINTL.vscode-language-pack-ja@1.0.0\n", stderr: "" };
    });
    const spawn = vi.fn();

    await expect(launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
    ], launchOverrides(context, {
      platform: "darwin",
      validateMacApplication: async () => application,
      executeFile,
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow(/metadata is invalid or unsafe/);
    expect(spawn).not.toHaveBeenCalled();
    expect(executeFile).toHaveBeenCalledTimes(2);
  });

  it.each(["missing", "malformed", "unsafe"] as const)(
    "does not relaunch when Japanese metadata is %s after the preparation window exits",
    async (metadataState) => {
      const context = makeBuildContext();
      buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
      const application = makeMacApplicationFixture(context.parent);
      const fixture = join(context.parent, "fixture.nui");
      writeText(fixture, "nui 1\n");
      const executeFile = vi.fn(async () => ({ stdout: "MS-CEINTL.vscode-language-pack-ja@1.0.0\n", stderr: "" }));
      const controlled = createControlledSpawn();
      const launchPromise = launchDogfood([
        "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
      ], launchOverrides(context, {
        platform: "darwin",
        validateMacApplication: async () => application,
        executeFile,
        spawn: controlled.spawn
      }));
      const settledLaunch = launchPromise.then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
      await controlled.waitForCall(1);
      const firstCall = controlled.calls[0];
      expect(firstCall).toBeDefined();
      if (metadataState === "malformed") {
        writeJapaneseLanguagePackMetadata(
          launchDirectoryArgument(firstCall!.args, "--user-data-dir"),
          launchDirectoryArgument(firstCall!.args, "--extensions-dir"),
          { malformed: true }
        );
      } else if (metadataState === "unsafe") {
        writeJapaneseLanguagePackMetadata(
          launchDirectoryArgument(firstCall!.args, "--user-data-dir"),
          launchDirectoryArgument(firstCall!.args, "--extensions-dir"),
          { translationPath: join(context.parent, "outside-after-preparation.i18n.json") }
        );
      }
      controlled.children[0]?.emit("exit", 0, null);
      controlled.children[0]?.emit("close", 0, null);

      const outcome = await settledLaunch;
      expect(outcome).toHaveProperty("error");
      expect((outcome as { error: Error }).error.message).toContain("Japanese locale setup did not produce safe language-pack metadata");
      expect(controlled.calls).toHaveLength(1);
      expect(executeFile).toHaveBeenCalledTimes(2);
    }
  );

  it.each([
    { kind: "spawn error", expected: "Could not launch VS Code: preparation spawn failed" },
    { kind: "signal", expected: "signal SIGTERM" },
    { kind: "nonzero exit", expected: "exit code 7" }
  ] as const)("does not relaunch after preparation %s", async ({ kind, expected }) => {
    const context = makeBuildContext();
    buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "fixture.nui");
    writeText(fixture, "nui 1\n");
    const executeFile = vi.fn(async () => ({ stdout: "MS-CEINTL.vscode-language-pack-ja@1.0.0\n", stderr: "" }));
    const controlled = createControlledSpawn();
    const launchPromise = launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
    ], launchOverrides(context, {
      platform: "darwin",
      validateMacApplication: async () => application,
      executeFile,
      spawn: controlled.spawn
    }));
    const settledLaunch = launchPromise.then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    await controlled.waitForCall(1);

    if (kind === "spawn error") controlled.children[0]?.emit("error", new Error("preparation spawn failed"));
    else if (kind === "signal") controlled.children[0]?.emit("exit", null, "SIGTERM");
    else controlled.children[0]?.emit("exit", 7, null);
    controlled.children[0]?.emit("close", null, null);

    const outcome = await settledLaunch;
    expect(outcome).toHaveProperty("error");
    expect((outcome as { error: Error }).error.message).toContain(expected);
    expect(controlled.calls).toHaveLength(1);
    expect(executeFile).toHaveBeenCalledTimes(2);
  });

  it("does not relaunch when the exact snapshot is corrupted after preparation", async () => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "fixture.nui");
    writeText(fixture, "nui 1\n");
    const executeFile = vi.fn(async () => ({ stdout: "MS-CEINTL.vscode-language-pack-ja@1.0.0\n", stderr: "" }));
    const controlled = createControlledSpawn();
    const launchPromise = launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
    ], launchOverrides(context, {
      platform: "darwin",
      validateMacApplication: async () => application,
      executeFile,
      spawn: controlled.spawn
    }));
    const settledLaunch = launchPromise.then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    await controlled.waitForCall(1);
    const firstCall = controlled.calls[0];
    expect(firstCall).toBeDefined();
    writeJapaneseLanguagePackMetadata(
      launchDirectoryArgument(firstCall!.args, "--user-data-dir"),
      launchDirectoryArgument(firstCall!.args, "--extensions-dir")
    );
    fs.appendFileSync(join(snapshotPathFor(context, metadata.identity), "extension", "dist", "extension.js"), "corrupt after preparation\n");
    controlled.children[0]?.emit("exit", 0, null);
    controlled.children[0]?.emit("close", 0, null);

    const outcome = await settledLaunch;
    expect(outcome).toHaveProperty("error");
    expect((outcome as { error: Error }).error.message).toContain("content hash mismatch");
    expect(controlled.calls).toHaveLength(1);
  });

  it("returns the isolated host exit code unchanged", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "exit.nui");
    writeText(fixture, "nui 1\n");
    const spawnCapture: { command?: string; args?: string[]; options?: DogfoodSpawnOptions } = {};

    const result = await launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", fixture
    ], launchOverrides(context, {
      platform: "darwin",
      validateMacApplication: async () => application,
      spawn: failingOrSuccessfulSpawn(spawnCapture, 23)
    }));

    expect(result).toBe(23);
  });

  it.each(["install", "list", "missing-pack"] as const)(
    "does not spawn VS Code when Japanese language-pack %s verification fails",
    async (failure) => {
      const context = makeBuildContext();
      buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
      const application = makeMacApplicationFixture(context.parent);
      const fixture = join(context.parent, "fixture.nui");
      writeText(fixture, "nui 1\n");
      const spawn = vi.fn();
      const messages: string[] = [];
      const executeFile = async (_command: string, args: string[]): Promise<{ stdout: string; stderr: string }> => {
        if (failure === "install" && args.includes("--install-extension")) throw new Error("install failed");
        if (failure === "list" && args.includes("--list-extensions")) throw new Error("list failed");
        if (failure === "missing-pack" && args.includes("--list-extensions")) return { stdout: "other.publisher@1.0.0\n", stderr: "" };
        return { stdout: "", stderr: "" };
      };

      const launch = launchDogfood([
        "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", "--locale", "ja", fixture
      ], launchOverrides(context, {
        platform: "darwin",
        validateMacApplication: async () => application,
        executeFile,
        spawn: spawn as unknown as DogfoodDependencies["spawn"],
        print: (message) => messages.push(message)
      }));
      const outcome = await launch.then(
        () => undefined,
        (error: unknown) => error
      );
      const allocatedRoot = allocatedSessionRoots.at(-1);
      expect(outcome).toBeInstanceOf(Error);
      expect((outcome as Error).message).toMatch(/Japanese VS Code language pack/);
      expect((outcome as Error).message).toContain(allocatedRoot);
      expect(messages).toContain(`Isolated root: ${allocatedRoot}`);
      expect(fs.existsSync(resolveTestSessionPath(allocatedRoot!))).toBe(true);
      expect(spawn).not.toHaveBeenCalled();
    }
  );

  it("rejects unsupported isolated platforms and source-tree fixtures before creating profiles", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context, SHA_A);
    const fixture = join(context.parent, "external.nui");
    writeText(fixture, "nui 1\n");
    const validateMacApplication = vi.fn(async () => makeMacApplicationFixture(context.parent));
    const spawn = vi.fn();
    const allocationsBefore = allocatedSessionRoots.length;

    await expect(launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", fixture
    ], launchOverrides(context, {
      platform: "linux",
      validateMacApplication,
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("requires macOS");
    expect(validateMacApplication).not.toHaveBeenCalled();
    expect(allocatedSessionRoots).toHaveLength(allocationsBefore);

    const macMetadata = buildSelectedSnapshotForPlatform(context, SHA_B, "darwin");
    const inRepositoryFixture = join(context.repositoryPath, "inside.nui");
    writeText(inRepositoryFixture, "nui 1\n");
    await expect(launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_B, "--isolated", inRepositoryFixture
    ], launchOverrides(context, {
      platform: "darwin",
      validateMacApplication,
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("outside the source checkout");
    expect(validateMacApplication).not.toHaveBeenCalled();
    expect(allocatedSessionRoots).toHaveLength(allocationsBefore);
    expect(fs.existsSync(snapshotPathFor(context, macMetadata.identity))).toBe(true);
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each([
    ["missing-snapshot", "Could not read snapshot.json"],
    ["missing-metadata", "Could not read snapshot.json"],
    ["corrupt-metadata", "Malformed snapshot.json"],
    ["mismatched-metadata", "identity does not match"],
    ["missing-runtime", "runtime file set differs"],
    ["manifest", "missing required runtime file: extension/dist/webview.css"],
    ["hash", "content hash mismatch"],
    ["evaluator", "runtime file set differs"]
  ] as const)("rejects an exact snapshot with %s before app validation, profile creation, or spawn", async (failure, expectedMessage) => {
    const context = makeBuildContext();
    const metadata = buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const snapshotPath = snapshotPathFor(context, metadata.identity);
    const metadataPath = join(snapshotPath, "snapshot.json");
    if (failure === "missing-snapshot") fs.rmSync(snapshotPath, { recursive: true });
    else if (failure === "missing-metadata") fs.rmSync(metadataPath);
    else if (failure === "corrupt-metadata") fs.writeFileSync(metadataPath, "not-json\n", "utf8");
    else if (failure === "mismatched-metadata") {
      const changed = { ...metadata, identity: `${SHA_B}-darwin-${process.arch}` };
      fs.writeFileSync(metadataPath, `${JSON.stringify(changed, null, 2)}\n`, "utf8");
    } else if (failure === "missing-runtime") fs.rmSync(join(snapshotPath, "extension", "dist", "webview.css"));
    else if (failure === "manifest") {
      const changedFiles = { ...metadata.files };
      delete changedFiles["extension/dist/webview.css"];
      fs.writeFileSync(metadataPath, `${JSON.stringify({ ...metadata, files: changedFiles }, null, 2)}\n`, "utf8");
    } else if (failure === "hash") {
      fs.appendFileSync(join(snapshotPath, "extension", "dist", "extension.js"), "tampered\n");
    } else fs.rmSync(join(snapshotPath, ...metadata.evaluatorPath.split("/")));
    const fixture = join(context.parent, "fixture.nui");
    writeText(fixture, "nui 1\n");
    const validateMacApplication = vi.fn(async () => makeMacApplicationFixture(context.parent));
    const spawn = vi.fn();
    const allocationsBefore = allocatedSessionRoots.length;

    await expect(launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", fixture
    ], launchOverrides(context, {
      platform: "darwin",
      validateMacApplication,
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow(expectedMessage);
    expect(validateMacApplication).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    expect(allocatedSessionRoots).toHaveLength(allocationsBefore);
  });

  it("validates the fixed Microsoft app signature, TeamIdentifier, bundle executable, and CLI", async () => {
    const context = makeBuildContext();
    const application = makeMacApplicationFixture(context.parent);
    const appPath = join(context.parent, "Visual Studio Code.app");
    const calls: Array<{ command: string; args: string[] }> = [];
    const executeFile = vi.fn(async (command: string, args: string[]) => {
      calls.push({ command, args });
      if (command === "/usr/bin/codesign" && args[0] === "-dv") {
        return { stdout: "", stderr: "Identifier=com.microsoft.VSCode\nTeamIdentifier=UBF8T346G9\n" };
      }
      if (command === "/usr/libexec/PlistBuddy") return { stdout: "Code\n", stderr: "" };
      return { stdout: "", stderr: "" };
    });

    await expect(validateMacAppBundle(appPath, {
      fileSystem: fs as unknown as DogfoodFileSystem,
      executeFile
    })).resolves.toEqual(application);
    expect(calls).toEqual([
      { command: "/usr/bin/codesign", args: ["--verify", "--deep", "--strict", appPath] },
      { command: "/usr/bin/codesign", args: ["-dv", "--verbose=4", appPath] },
      { command: "/usr/libexec/PlistBuddy", args: ["-c", "Print :CFBundleExecutable", join(appPath, "Contents", "Info.plist")] }
    ]);
  });

  it("does not create an isolated profile or spawn an app when signature verification fails", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshotForPlatform(context, SHA_A, "darwin");
    const application = makeMacApplicationFixture(context.parent);
    const fixture = join(context.parent, "fixture.nui");
    writeText(fixture, "nui 1\n");
    const executeFile = vi.fn(async () => { throw new Error("signature stderr: invalid seal"); });
    const validateMacApplication = vi.fn(async (appPath: string) => {
      expect(appPath).toBe("/Applications/Visual Studio Code.app");
      return validateMacAppBundle(join(context.parent, "Visual Studio Code.app"), {
        fileSystem: fs as unknown as DogfoodFileSystem,
        executeFile
      });
    });
    const spawn = vi.fn();
    const allocationsBefore = allocatedSessionRoots.length;

    await expect(launchDogfood([
      "--root", context.dogfoodRoot, "--tested-sha", SHA_A, "--isolated", fixture
    ], launchOverrides(context, {
      platform: "darwin",
      validateMacApplication,
      executeFile,
      spawn: spawn as unknown as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("signature stderr: invalid seal");
    expect(validateMacApplication).toHaveBeenCalledWith("/Applications/Visual Studio Code.app");
    expect(spawn).not.toHaveBeenCalled();
    expect(allocatedSessionRoots).toHaveLength(allocationsBefore);
    expect(application.executablePath).toContain("Visual Studio Code.app");
  });

  it.each(["signature", "team", "unsafe-executable", "missing-executable", "missing-app"] as const)(
    "rejects a macOS app with %s before isolated launch setup",
    async (failure) => {
      const context = makeBuildContext();
      const application = makeMacApplicationFixture(context.parent);
      const appPath = join(context.parent, "Visual Studio Code.app");
      let calls = 0;
      const executeFile = async (command: string, args: string[]): Promise<{ stdout: string; stderr: string }> => {
        calls += 1;
        if (failure === "signature" && command === "/usr/bin/codesign" && args[0] === "--verify") {
          throw new Error("signature verification failed");
        }
        if (failure === "team" && args[0] === "-dv") return { stdout: "", stderr: "TeamIdentifier=OTHER\n" };
        if (failure === "unsafe-executable" && command === "/usr/libexec/PlistBuddy") return { stdout: "../Code\n", stderr: "" };
        if (failure === "missing-executable" && command === "/usr/libexec/PlistBuddy") return { stdout: "MissingCode\n", stderr: "" };
        return command === "/usr/libexec/PlistBuddy"
          ? { stdout: "Code\n", stderr: "" }
          : { stdout: "", stderr: "TeamIdentifier=UBF8T346G9\n" };
      };
      const targetApp = failure === "missing-app" ? join(context.parent, "Missing.app") : appPath;

      if (failure === "signature") {
        await expect(validateMacAppBundle(targetApp, { fileSystem: fs as unknown as DogfoodFileSystem, executeFile }))
          .rejects.toThrow("signature verification failed");
      } else if (failure === "team") {
        await expect(validateMacAppBundle(targetApp, { fileSystem: fs as unknown as DogfoodFileSystem, executeFile }))
          .rejects.toThrow("TeamIdentifier=UBF8T346G9");
      } else if (failure === "unsafe-executable") {
        await expect(validateMacAppBundle(targetApp, { fileSystem: fs as unknown as DogfoodFileSystem, executeFile }))
          .rejects.toThrow("unsafe CFBundleExecutable");
      } else if (failure === "missing-executable") {
        await expect(validateMacAppBundle(targetApp, { fileSystem: fs as unknown as DogfoodFileSystem, executeFile }))
          .rejects.toThrow("app executable is missing or invalid");
      } else {
        await expect(validateMacAppBundle(targetApp, { fileSystem: fs as unknown as DogfoodFileSystem, executeFile }))
          .rejects.toThrow("app bundle is missing or unreadable");
      }
      expect(calls).toBe(failure === "missing-app" ? 0 : failure === "signature" ? 1 : failure === "team" ? 2 : 3);
      expect(application.executablePath).toContain("Visual Studio Code.app");
    }
  );

  it("rejects multiple positional targets and unknown options", () => {
    expect(() => parseLaunchArguments(["first.nui", "second.nui"])).toThrow("at most one");
    expect(() => parseLaunchArguments(["--surprise"])).toThrow("Unknown dogfood:launch option");
    expect(() => parseBuildArguments(["--surprise"])).toThrow("Unknown dogfood:build option");
  });

  it("propagates a VS Code spawn error as a launch failure", async () => {
    const context = makeBuildContext();
    buildSelectedSnapshot(context);
    const spawn = (): Pick<import("node:child_process").ChildProcess, "once"> => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("error", new Error("spawn denied")));
      return child as unknown as Pick<import("node:child_process").ChildProcess, "once">;
    };
    await expect(launchDogfood(["--root", context.dogfoodRoot], launchOverrides(context, {
      spawn: spawn as DogfoodDependencies["spawn"]
    }))).rejects.toThrow("Could not launch VS Code: spawn denied");
  });
});
