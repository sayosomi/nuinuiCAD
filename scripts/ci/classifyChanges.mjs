import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const OUTPUT_KEYS = [
  "node",
  "full_node",
  "vscode",
  "rust",
  "parity",
  "workflow",
  "unknown"
];

const REQUESTED_VERIFICATION_TOKENS = ["full-node", "parity", "rust"];
const PR_ARGUMENTS = new Map([
  ["--pr-head", "head"],
  ["--pr-base", "base"],
  ["--tested-sha", "tested"]
]);
const COMMIT_SHA_PATTERN = /^[0-9a-fA-F]{40}$/;

const POLICY_FILES = new Set([
  ".editorconfig",
  ".gitattributes",
  ".gitignore",
  "AGENTS.md",
  "ARCHITECTURE.md",
  "CODE_OF_CONDUCT",
  "CODEOWNERS",
  "CONTRIBUTING",
  "LICENSE"
]);

const PARITY_SOURCE_DIRECTORIES = [
  "src/document/",
  "src/dsl/",
  "src/scalars/",
  "src/model/",
  "src/geometry/"
];

const FULL_NODE_FILES = new Set([
  "package.json",
  "package-lock.json",
  "vite.config.ts",
  "eslint.config.js",
  "tsconfig.app.json",
  "tsconfig.json",
  "tsconfig.node.json",
  "vscode-extension/package.json",
  "vscode-extension/tsconfig.json",
  "vscode-extension/language-configuration.json",
  "test/rustStdioGlobalSetup.ts",
  "src/test/setup.ts"
]);
const PARITY_TEST_FILES = new Set([
  "test/evaluationParity.test.ts",
  "test/extractIntervalRuntime.test.ts",
  "test/extractDeclarationRuntime.test.ts",
  "test/pathDistanceRuntime.test.ts",
  "test/tangentAngleRuntime.test.ts",
  "test/transformCopyDeclarationRuntime.test.ts",
  "test/issue1701ExtractMoveConst.test.ts"
]);

const LIFECYCLE_STRESS_RUNNER = "scripts/ci/runLifecycleStress.mjs";
const TEST_BACKED_DOCUMENTATION_PREFIX = "docs/module/manual-fixtures/";
const DSL_REFERENCE_ROOT_FILES = new Set(["llms.txt", "llms-full.txt"]);

const fullCheckFlags = () => ({
  node: true,
  full_node: true,
  vscode: true,
  rust: true,
  parity: true,
  workflow: false,
  unknown: true
});

const emptyFlags = () => ({
  node: false,
  full_node: false,
  vscode: false,
  rust: false,
  parity: false,
  workflow: false,
  unknown: false
});

const isTestOnlyPath = (path) =>
  /(?:^|\/)(?:test|tests|__tests__)(?:\/|$)/.test(path) ||
  /(?:^|\/)[^/]+\.(?:test|spec)(?:\.[^/]+)+$/.test(path);

const isDocumentationPath = (path) =>
  (path.startsWith("docs/") && path.endsWith(".md")) ||
  path.startsWith(".claude/") ||
  path.endsWith(".md") ||
  POLICY_FILES.has(path) ||
  [...POLICY_FILES].some((file) => path.endsWith(`/${file}`));

const isDslReferencePath = (path) =>
  DSL_REFERENCE_ROOT_FILES.has(path) || path === "docs/dsl.md" || path.startsWith("docs/dsl/");

const isParityTestPath = (path) =>
  path.startsWith("test/fixtures/evaluation/");

const isParitySourcePath = (path) =>
  path === "src/types/geometry.ts" ||
  PARITY_SOURCE_DIRECTORIES.some((directory) => path.startsWith(directory));

const isFullNodePath = (path) =>
  FULL_NODE_FILES.has(path) ||
  path.startsWith("vscode-extension/syntaxes/");

const isRootNodeInput = (path) =>
  path === "index.html" ||
  path.startsWith("public/");

const isRustPath = (path) =>
  path.startsWith("rust-evaluator/");

const isRustParityPath = (path) =>
  path.startsWith("rust-evaluator/src/evaluation/") ||
  path === "rust-evaluator/examples/evaluate_fixture.rs";

const isSharedRustFixturePath = (path) =>
  path === "test/fixtures/typed-expressions.json" ||
  path.startsWith("test/fixtures/scalars/");

const isKnownFixturePath = (path) => path.startsWith("test/fixtures/");

const isRustIntegrationTestPath = (path) =>
  /^test\/[^/]+Rust\.integration\.test\.ts$/.test(path);

const isEvaluationParitySupportPath = (path) =>
  path === "test/evaluationParitySupport.ts";

const isTestBackedDocumentationPath = (path) =>
  path === "docs/command-id-map.md" ||
  path.startsWith(TEST_BACKED_DOCUMENTATION_PREFIX);

const isStatePath = (path) => path.startsWith("src/state/");
const isSharedNodeRuntimePath = (path) => path.startsWith("src/node/");

const classifyPath = (path) => {
  if (isTestBackedDocumentationPath(path)) {
    const flags = emptyFlags();
    flags.node = true;
    flags.full_node = true;
    return flags;
  }

  if (isDslReferencePath(path)) {
    const flags = emptyFlags();
    flags.node = true;
    return flags;
  }

  if (isDocumentationPath(path)) {
    return emptyFlags();
  }

  if (path === LIFECYCLE_STRESS_RUNNER) {
    const flags = emptyFlags();
    flags.node = true;
    flags.full_node = true;
    flags.workflow = true;
    return flags;
  }

  if (path.startsWith(".github/workflows/") || path.startsWith("scripts/ci/")) {
    const flags = emptyFlags();
    flags.workflow = true;
    return flags;
  }

  if (isRustPath(path)) {
    const flags = emptyFlags();
    flags.rust = true;
    const rustStdioHost = path === "rust-evaluator/src/bin/evaluation_stdio.rs";
    flags.parity = isRustParityPath(path) || rustStdioHost;
    if (rustStdioHost || path.startsWith("rust-evaluator/src/output/")) {
      flags.node = true;
      flags.full_node = true;
    }
    return flags;
  }

  if (isSharedRustFixturePath(path)) {
    const flags = emptyFlags();
    flags.node = true;
    flags.rust = true;
    return flags;
  }

  if (isRustIntegrationTestPath(path)) {
    const flags = emptyFlags();
    flags.node = true;
    flags.full_node = true;
    return flags;
  }

  if (PARITY_TEST_FILES.has(path)) {
    const flags = emptyFlags();
    flags.node = true;
    flags.parity = true;
    return flags;
  }

  if (isEvaluationParitySupportPath(path)) {
    const flags = emptyFlags();
    flags.node = true;
    flags.full_node = true;
    flags.parity = true;
    return flags;
  }

  if (isParityTestPath(path)) {
    const flags = emptyFlags();
    flags.parity = true;
    return flags;
  }

  if (isKnownFixturePath(path)) {
    return null;
  }

  if (isStatePath(path) || isSharedNodeRuntimePath(path)) {
    const flags = emptyFlags();
    flags.node = true;
    flags.full_node = true;
    flags.vscode = true;
    return flags;
  }

  if (isFullNodePath(path)) {
    const flags = emptyFlags();
    flags.node = true;
    flags.full_node = true;
    flags.vscode =
      path === "package.json" ||
      path === "package-lock.json" ||
      path.startsWith("vscode-extension/");
    return flags;
  }

  if (path.startsWith("src/") ||
      path.startsWith("test/") ||
      path.startsWith("mcp-server/") ||
      path.startsWith("vscode-extension/") ||
      (path.startsWith("scripts/") && !path.startsWith("scripts/ci/")) ||
      isRootNodeInput(path)) {
    const flags = emptyFlags();
    flags.node = true;

    const testOnly = isTestOnlyPath(path);
    const productionSource = path.startsWith("src/") && !testOnly;
    const paritySource = productionSource && isParitySourcePath(path);

    flags.vscode =
      !testOnly &&
      (productionSource ||
        path.startsWith("vscode-extension/") ||
        path.startsWith("scripts/vscode/"));
    flags.parity = paritySource;
    flags.full_node = paritySource;
    return flags;
  }

  return null;
};

export function classifyChangedPaths(paths = []) {
  if (!Array.isArray(paths) || paths.length === 0) {
    return fullCheckFlags();
  }

  const result = emptyFlags();
  for (const path of paths) {
    if (
      typeof path !== "string" ||
      path.length === 0 ||
      path.includes("\0") ||
      path.startsWith("/") ||
      path.startsWith("../") ||
      path.includes("/../")
    ) {
      return fullCheckFlags();
    }

    const flags = classifyPath(path);
    if (flags === null) {
      return fullCheckFlags();
    }

    for (const key of OUTPUT_KEYS) {
      result[key] ||= flags[key];
    }
  }

  return result;
}

const outputLines = (flags) =>
  OUTPUT_KEYS.map((key) => `${key}=${flags[key]}`).join("\n");

const runGit = (args, input, encoding = "utf8") => {
  const result = spawnSync("git", args, {
    ...(input === undefined ? {} : { input }),
    encoding,
    maxBuffer: 16 * 1024 * 1024
  });
  if (result.error || result.status !== 0) {
    throw new Error("Git verification command failed");
  }
  return result.stdout;
};

const parseCliArguments = (args) => {
  let fullMode = false;
  const identity = {};

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--full") {
      if (fullMode) throw new Error("Duplicate --full argument");
      fullMode = true;
      continue;
    }

    const identityKey = PR_ARGUMENTS.get(argument);
    if (!identityKey) throw new Error("Unknown classifier argument");
    if (Object.hasOwn(identity, identityKey)) throw new Error("Duplicate PR identity argument");

    const value = args[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error("Missing PR identity value");
    }
    identity[identityKey] = value;
    index += 1;
  }

  const identityKeys = Object.keys(identity);
  if (identityKeys.length !== 0 && identityKeys.length !== PR_ARGUMENTS.size) {
    throw new Error("Incomplete PR identity arguments");
  }

  return {
    fullMode,
    identity: identityKeys.length === 0 ? null : identity
  };
};

const validateCommitSha = (value, name) => {
  if (
    typeof value !== "string" ||
    !COMMIT_SHA_PATTERN.test(value) ||
    /^0+$/.test(value)
  ) {
    throw new Error(`Invalid ${name} commit SHA`);
  }
  return value.toLowerCase();
};

const getCommitType = (sha, name) => {
  const type = runGit(["cat-file", "-t", sha]).trim();
  if (type !== "commit") throw new Error(`${name} SHA is not a commit`);
  return sha;
};

const parseRequestedTokens = (value) => {
  const tokens = value.split(",").map((token) => token.replace(/^[ \t]+|[ \t]+$/g, ""));
  if (
    tokens.length === 0 ||
    tokens.some((token) => token.length === 0 || !REQUESTED_VERIFICATION_TOKENS.includes(token)) ||
    new Set(tokens).size !== tokens.length
  ) {
    throw new Error("Invalid CI-Verification value");
  }
  return tokens;
};

const isReservedVerificationLine = (line) =>
  /^[ \t]*CI-Verification(?=$|\s|[:=])/i.test(line);

const extractCommitMessage = (headSha) => {
  const commitObject = runGit(["cat-file", "commit", headSha], undefined, "buffer");
  const messageStart = commitObject.indexOf(Buffer.from("\n\n"));
  if (messageStart < 0) throw new Error("Malformed PR HEAD commit object");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(commitObject.subarray(messageStart + 2));
  } catch {
    throw new Error("PR HEAD commit message is not valid UTF-8");
  }
};

// Compatibility for the specific two-line body used when a separating
// blank line was forgotten. This is not a general final-line trailer parser.
const isAdjacentRefsVerification = (lines, reservedLine) => {
  const [subject, firstBlank] = lines;
  if (firstBlank !== "" || !subject || /^[\s>"']/.test(subject) ||
      /^---(?:[ \t\r]|$)/.test(subject) ||
      /^(?:```|~~~|#? ?-{3,}[ \t]*>8)/.test(subject) ||
      /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(subject)) {
    return false;
  }
  let refsIndex = 2;
  while (lines[refsIndex] === "") refsIndex += 1;
  return /^Refs #[1-9][0-9]*[ \t]*$/.test(lines[refsIndex] ?? "") &&
    lines[refsIndex + 1] === reservedLine &&
    lines.slice(refsIndex + 2).every((line) => /^[ \t]*$/.test(line));
};

const parseCommitVerification = (message) => {
  const rawLines = message.split("\n");
  const reservedLines = rawLines.filter(isReservedVerificationLine);
  const parsedTrailers = runGit(["interpret-trailers", "--parse", "--no-divider"], message)
    .split("\n")
    .filter((line) => line.length > 0);
  const parsedVerificationLines = parsedTrailers.filter(isReservedVerificationLine);

  if (reservedLines.length === 0) {
    if (parsedVerificationLines.length !== 0) throw new Error("Unexpected parsed CI-Verification trailer");
    return [];
  }
  if (reservedLines.length !== 1 || parsedVerificationLines.length > 1) {
    throw new Error("CI-Verification must appear once in the final trailer block");
  }

  const rawLine = reservedLines[0];
  const rawMatch = /^CI-Verification:[ \t]+(.*?)[ \t]*$/.exec(rawLine);
  if (!rawMatch) throw new Error("Malformed CI-Verification trailer line");
  const rawTokens = parseRequestedTokens(rawMatch[1]);

  if (parsedVerificationLines.length === 0) {
    if (!isAdjacentRefsVerification(rawLines, rawLine)) {
      throw new Error("Separate the final CI-Verification trailer with a blank line; allowed checks: full-node, parity, rust");
    }
    return rawTokens;
  }

  const parsedMatch = /^CI-Verification: (.*)$/.exec(parsedVerificationLines[0]);
  if (!parsedMatch) throw new Error("Git did not parse a canonical CI-Verification trailer");
  const parsedTokens = parseRequestedTokens(parsedMatch[1]);
  if (rawTokens.length !== parsedTokens.length || rawTokens.some((token, index) => token !== parsedTokens[index])) {
    throw new Error("Git trailer parsing changed the CI-Verification value");
  }
  return rawTokens;
};

const verifyPullRequestIdentity = (identity) => {
  const head = validateCommitSha(identity.head, "PR head");
  const base = validateCommitSha(identity.base, "PR base");
  const tested = validateCommitSha(identity.tested, "tested");

  getCommitType(head, "PR head");
  getCommitType(base, "PR base");
  getCommitType(tested, "tested");

  const checkoutHead = runGit(["rev-parse", "--verify", "HEAD"]).trim().toLowerCase();
  if (checkoutHead !== tested) throw new Error("Checkout HEAD does not match tested SHA");

  const commitAndParents = runGit(["rev-list", "--parents", "-n", "1", tested])
    .trim()
    .split(/\s+/);
  const parents = commitAndParents.slice(1).map((sha) => sha.toLowerCase());
  if (
    commitAndParents[0]?.toLowerCase() !== tested ||
    parents.length !== 2 ||
    parents[0] !== base ||
    parents[1] !== head
  ) {
    throw new Error("Tested commit parents do not match PR base and head");
  }

  return {
    head,
    base,
    tested,
    requestedTokens: parseCommitVerification(extractCommitMessage(head))
  };
};

const composeRequestedFlags = (automaticFlags, requestedTokens) => {
  const effectiveFlags = { ...automaticFlags };
  if (requestedTokens.includes("full-node")) {
    effectiveFlags.node = true;
    effectiveFlags.full_node = true;
  }
  if (requestedTokens.includes("parity")) effectiveFlags.parity = true;
  if (requestedTokens.includes("rust")) effectiveFlags.rust = true;
  return effectiveFlags;
};

const describeFlags = (flags) =>
  OUTPUT_KEYS.map((key) => `${key}=${flags[key]}`).join(",");

const runCli = () => {
  try {
    const { fullMode, identity } = parseCliArguments(process.argv.slice(2));
    const input = readFileSync(0);
    const paths = input
      .toString("utf8")
      .split("\0")
      .filter((path) => path.length > 0);
    const automaticFlags = fullMode ? fullCheckFlags() : classifyChangedPaths(paths);
    const verification = identity === null ? null : verifyPullRequestIdentity(identity);
    const requestedTokens = verification?.requestedTokens ?? [];
    const effectiveFlags = composeRequestedFlags(automaticFlags, requestedTokens);
    const requestedEvidence = REQUESTED_VERIFICATION_TOKENS
      .filter((token) => requestedTokens.includes(token))
      .join(",") || "none";
    const identityEvidence = verification === null
      ? ""
      : ` head=${verification.head} base=${verification.base} tested=${verification.tested}`;

    process.stderr.write(
      `CI verification evidence: requested=${requestedEvidence} ` +
      `automatic=${describeFlags(automaticFlags)} ` +
      `effective=${describeFlags(effectiveFlags)}${identityEvidence}\n`
    );
    process.stdout.write(`${outputLines(effectiveFlags)}\n`);
  } catch (error) {
    process.stderr.write(`CI verification classification failed: ${error.message}\n`);
    process.exitCode = 1;
  }
};

if (import.meta.url === `file://${process.argv[1]}`) {
  runCli();
}
