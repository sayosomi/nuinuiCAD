import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { classifyChangedPaths } from "./classifyChanges.mjs";

const classifierCliPath = fileURLToPath(new URL("./classifyChanges.mjs", import.meta.url));
const workflowPath = fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url));

const flags = (overrides = {}) => ({
  node: false,
  full_node: false,
  vscode: false,
  rust: false,
  parity: false,
  workflow: false,
  unknown: false,
  ...overrides
});

const classifyChangedPathsViaCli = (paths) => {
  const result = spawnSync(process.execPath, [classifierCliPath], {
    input: `${paths.join("\0")}\0`,
    encoding: "utf8"
  });

  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return Object.fromEntries(
    result.stdout.trimEnd().split("\n").map((line) => {
      const [key, value] = line.split("=");
      return [key, value === "true"];
    })
  );
};

const cases = [
  {
    name: "docs-only",
    paths: ["docs/ci.md", "AGENTS.md"],
    expected: flags()
  },
  {
    name: "implemented DSL landing page documentation",
    paths: ["docs/dsl.md"],
    expected: flags({ node: true })
  },
  {
    name: "English DSL reference documentation",
    paths: ["docs/dsl/en/constructions.md", "docs/dsl/en/builtins.md"],
    expected: flags({ node: true })
  },
  {
    name: "root llms.txt output change or deletion",
    paths: ["llms.txt"],
    expected: flags({ node: true })
  },
  {
    name: "root llms-full.txt output change or deletion",
    paths: ["llms-full.txt"],
    expected: flags({ node: true })
  },
  {
    name: "any file under the DSL reference tree",
    paths: ["docs/dsl/fixtures/example.nui"],
    expected: flags({ node: true })
  },
  {
    name: "test-backed command ID documentation",
    paths: ["docs/command-id-map.md"],
    expected: flags({ node: true, full_node: true })
  },
  {
    name: "test-backed manual fixture documentation",
    paths: ["docs/module/manual-fixtures/sample.nui"],
    expected: flags({ node: true, full_node: true })
  },
  {
    name: "unknown non-Markdown docs path",
    paths: ["docs/module/new-fixture.nui"],
    expected: flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  },
  {
    name: "workflow-only",
    paths: [".github/workflows/ci.yml", "scripts/ci/classifyChanges.mjs"],
    expected: flags({ workflow: true })
  },
  {
    name: "lifecycle stress runner",
    paths: ["scripts/ci/runLifecycleStress.mjs"],
    expected: flags({ node: true, full_node: true, workflow: true })
  },
  {
    name: "MCP server source and tests",
    paths: ["mcp-server/src/server.ts", "mcp-server/test/stdio.test.ts"],
    expected: flags({ node: true })
  },
  {
    name: "ordinary Canvas/UI TypeScript",
    paths: ["src/components/Canvas.tsx"],
    expected: flags({ node: true, vscode: true })
  },
  {
    name: "src/state changes",
    paths: ["src/state/documentStore.ts"],
    expected: flags({ node: true, full_node: true, vscode: true })
  },
  {
    name: "shared Node host runtime",
    paths: ["src/node/rustEvaluationProcess.ts"],
    expected: flags({ node: true, full_node: true, vscode: true })
  },
  {
    name: "VS Code host source",
    paths: ["src/vscode/host.ts", "vscode-extension/src/extension.ts", "scripts/vscode/build.mjs"],
    expected: flags({ node: true, vscode: true })
  },
  {
    name: "VS Code language configuration",
    paths: ["vscode-extension/language-configuration.json"],
    expected: flags({ node: true, full_node: true, vscode: true })
  },
  {
    name: "VS Code syntax grammar",
    paths: ["vscode-extension/syntaxes/nui.tmLanguage.json"],
    expected: flags({ node: true, full_node: true, vscode: true })
  },
  {
    name: "deleted Tauri path uses the fail-safe full check set",
    paths: ["src-tauri/src/window.rs"],
    expected: flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  },
  {
    name: "Rust evaluator implementation",
    paths: ["rust-evaluator/src/evaluation/evaluator.rs"],
    expected: flags({ rust: true, parity: true })
  },
  {
    name: "Rust evaluator stdio host",
    paths: ["rust-evaluator/src/bin/evaluation_stdio.rs"],
    expected: flags({ rust: true, node: true, full_node: true, parity: true })
  },
  {
    name: "Rust evaluator output module",
    paths: ["rust-evaluator/src/output/mod.rs"],
    expected: flags({ rust: true, node: true, full_node: true })
  },
  {
    name: "Rust evaluator output payload",
    paths: ["rust-evaluator/src/output/payload.rs"],
    expected: flags({ rust: true, node: true, full_node: true })
  },
  {
    name: "Rust evaluator PDF output",
    paths: ["rust-evaluator/src/output/pdf.rs"],
    expected: flags({ rust: true, node: true, full_node: true })
  },
  {
    name: "Rust evaluator SVG output",
    paths: ["rust-evaluator/src/output/svg.rs"],
    expected: flags({ rust: true, node: true, full_node: true })
  },
  {
    name: "Rust evaluator embedded PDF font resource",
    paths: ["rust-evaluator/src/output/pdf_cmap/UniJIS-UCS2-H"],
    expected: flags({ rust: true, node: true, full_node: true })
  },
  {
    name: "Rust evaluator embedded PDF supplement resource",
    paths: ["rust-evaluator/src/output/pdf_cmap/ucs2_supplement2.bin"],
    expected: flags({ rust: true, node: true, full_node: true })
  },
  {
    name: "Rust evaluator output documentation keeps docs-only classification",
    paths: ["rust-evaluator/src/output/README.md"],
    expected: flags()
  },
  {
    name: "Rust evaluator output policy file keeps docs-only classification",
    paths: ["rust-evaluator/src/output/AGENTS.md"],
    expected: flags()
  },
  {
    name: "Rust evaluator non-output source stays rust-only",
    paths: ["rust-evaluator/src/outputOther.rs"],
    expected: flags({ rust: true })
  },
  {
    name: "Rust evaluator manifest stays rust-only",
    paths: ["rust-evaluator/Cargo.toml"],
    expected: flags({ rust: true })
  },
  {
    name: "Rust evaluator lockfile stays rust-only",
    paths: ["rust-evaluator/Cargo.lock"],
    expected: flags({ rust: true })
  },
  {
    name: "Rust evaluator library root stays rust-only",
    paths: ["rust-evaluator/src/lib.rs"],
    expected: flags({ rust: true })
  },
  {
    name: "Rust evaluator example keeps parity classification",
    paths: ["rust-evaluator/examples/evaluate_fixture.rs"],
    expected: flags({ rust: true, parity: true })
  },
  {
    name: "Rust evaluator ordinary integration test stays rust-only",
    paths: ["rust-evaluator/tests/offset_hover_metadata.rs"],
    expected: flags({ rust: true })
  },
  {
    name: "evaluation parity test",
    paths: ["test/evaluationParity.test.ts"],
    expected: flags({ node: true, parity: true })
  },
  {
    name: "shared Rust stdio global setup",
    paths: ["test/rustStdioGlobalSetup.ts"],
    expected: flags({ node: true, full_node: true })
  },
  {
    name: "shared Vitest setup file",
    paths: ["src/test/setup.ts"],
    expected: flags({ node: true, full_node: true })
  },
  {
    name: "extract interval runtime parity test",
    paths: ["test/extractIntervalRuntime.test.ts"],
    expected: flags({ node: true, parity: true })
  },
  {
    name: "extract declaration runtime parity test",
    paths: ["test/extractDeclarationRuntime.test.ts"],
    expected: flags({ node: true, parity: true })
  },
  {
    name: "path distance runtime parity test",
    paths: ["test/pathDistanceRuntime.test.ts"],
    expected: flags({ node: true, parity: true })
  },
  {
    name: "tangent angle runtime parity test",
    paths: ["test/tangentAngleRuntime.test.ts"],
    expected: flags({ node: true, parity: true })
  },
  {
    name: "transform copy declaration runtime parity test",
    paths: ["test/transformCopyDeclarationRuntime.test.ts"],
    expected: flags({ node: true, parity: true })
  },
  {
    name: "issue 1701 extract move const parity test",
    paths: ["test/issue1701ExtractMoveConst.test.ts"],
    expected: flags({ node: true, parity: true })
  },
  {
    name: "mixed setup and parity paths preserve the flag union",
    paths: ["test/rustStdioGlobalSetup.ts", "test/extractIntervalRuntime.test.ts"],
    expected: flags({ node: true, full_node: true, parity: true })
  },
  {
    name: "mixed setup, parity, and Canvas paths preserve the flag union",
    paths: ["src/test/setup.ts", "test/extractIntervalRuntime.test.ts", "src/components/Canvas.tsx"],
    expected: flags({ node: true, full_node: true, vscode: true, parity: true })
  },
  {
    name: "Rust output and ordinary Canvas changes preserve the flag union",
    paths: ["rust-evaluator/src/output/pdf.rs", "src/components/Canvas.tsx"],
    expected: flags({ node: true, full_node: true, vscode: true, rust: true })
  },
  {
    name: "Rust output and parity test changes preserve the flag union",
    paths: ["rust-evaluator/src/output/svg.rs", "test/evaluationParity.test.ts"],
    expected: flags({ node: true, full_node: true, rust: true, parity: true })
  },
  {
    name: "Rust stdio and output changes preserve the flag union",
    paths: ["rust-evaluator/src/bin/evaluation_stdio.rs", "rust-evaluator/src/output/pdf.rs"],
    expected: flags({ node: true, full_node: true, rust: true, parity: true })
  },
  {
    name: "mixed setup and parity paths with unknown input fail safe",
    paths: ["test/rustStdioGlobalSetup.ts", "test/extractIntervalRuntime.test.ts", "unknown-verification-path"],
    expected: flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  },
  {
    name: "near-name setup tests remain ordinary test-only paths",
    paths: ["test/rustStdioGlobalSetup.test.ts", "src/test/setupSupport.ts"],
    expected: flags({ node: true })
  },
  {
    name: "near-name parity helper remains ordinary test-only path",
    paths: ["test/pathDistanceRuntimeHelpers.test.ts"],
    expected: flags({ node: true })
  },
  {
    name: "evaluation parity support",
    paths: ["test/evaluationParitySupport.ts"],
    expected: flags({ node: true, full_node: true, parity: true })
  },
  {
    name: "ordinary adjacent evaluation test",
    paths: ["test/evaluationParityHelpers.test.ts"],
    expected: flags({ node: true })
  },
  {
    name: "evaluation parity fixtures",
    paths: ["test/fixtures/evaluation/basic.json"],
    expected: flags({ parity: true })
  },
  {
    name: "typed expression fixture",
    paths: ["test/fixtures/typed-expressions.json"],
    expected: flags({ node: true, rust: true })
  },
  {
    name: "scalar fixtures",
    paths: ["test/fixtures/scalars/length.json"],
    expected: flags({ node: true, rust: true })
  },
  {
    name: "unknown test fixture path",
    paths: ["test/fixtures/future-input.yaml"],
    expected: flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  },
  {
    name: "Rust-backed Vitest integration test",
    paths: ["test/documentRust.integration.test.ts"],
    expected: flags({ node: true, full_node: true })
  },
  {
    name: "parity-critical TypeScript",
    paths: ["src/document/document.ts", "src/types/geometry.ts"],
    expected: flags({ node: true, full_node: true, vscode: true, parity: true })
  },
  {
    name: "broad package/build config",
    paths: ["package.json", "vite.config.ts", "tsconfig.app.json"],
    expected: flags({ node: true, full_node: true, vscode: true })
  },
  {
    name: "unknown root config path",
    paths: ["future.config.json"],
    expected: flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  },
  {
    name: "mixed docs and application changes",
    paths: ["README.md", "src/components/Canvas.tsx"],
    expected: flags({ node: true, vscode: true })
  },
  {
    name: "test-only file inside a core source directory",
    paths: ["src/dsl/dslParser.test.ts", "src/vscode/host.test.ts"],
    expected: flags({ node: true })
  },
  {
    name: "unknown path fail-safe",
    paths: ["tools/experimental-input.txt"],
    expected: flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  },
  {
    name: "empty/unresolved input fail-safe",
    paths: [],
    expected: flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  }
];

for (const { name, paths, expected } of cases) {
  test(name, () => {
    assert.deepEqual(classifyChangedPaths(paths), expected);
  });
}

test("invalid path input uses the fail-safe full check set", () => {
  assert.deepEqual(
    classifyChangedPaths(["src/components/Canvas.tsx", ""]),
    flags({
      node: true,
      full_node: true,
      vscode: true,
      rust: true,
      parity: true,
      unknown: true
    })
  );
});

const cliCases = [
  {
    name: "singleton stdio path selects its independent flags",
    paths: ["rust-evaluator/src/bin/evaluation_stdio.rs"],
    expected: flags({ rust: true, node: true, full_node: true, parity: true })
  },
  {
    name: "singleton output path selects no parity or VS Code job",
    paths: ["rust-evaluator/src/output/pdf.rs"],
    expected: flags({ rust: true, node: true, full_node: true })
  },
  {
    name: "mixed output and Canvas paths union independent flags",
    paths: ["rust-evaluator/src/output/svg.rs", "src/components/Canvas.tsx"],
    expected: flags({ rust: true, node: true, full_node: true, vscode: true })
  },
  {
    name: "near-prefix output path does not select full Node",
    paths: ["rust-evaluator/src/outputOther.rs"],
    expected: flags({ rust: true })
  },
  {
    name: "NUL-delimited stdio and output paths union flags",
    paths: ["rust-evaluator/src/bin/evaluation_stdio.rs", "rust-evaluator/src/output/pdf.rs"],
    expected: flags({ rust: true, node: true, full_node: true, parity: true })
  }
];

for (const { name, paths, expected } of cliCases) {
  test(`classifier CLI: ${name}`, () => {
    assert.deepEqual(classifyChangedPathsViaCli(paths), expected);
  });
}

const outputKeys = Object.keys(flags());
const verificationTokens = ["full-node", "parity", "rust"];

const runClassifierCli = ({ paths = [], args = [], cwd, env } = {}) => {
  const input = paths.length === 0 ? "" : `${paths.join("\0")}\0`;
  return spawnSync(process.execPath, [classifierCliPath, ...args], {
    cwd,
    env: { ...process.env, ...env },
    input,
    encoding: "utf8"
  });
};

const assertBooleanOutputs = (result, expected) => {
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  const lines = result.stdout.trimEnd().split("\n");
  assert.equal(lines.length, outputKeys.length, "classifier must emit each output exactly once");
  const parsed = lines.map((line) => {
    const match = /^(node|full_node|vscode|rust|parity|workflow|unknown)=(true|false)$/.exec(line);
    assert.ok(match, `unexpected classifier output line: ${line}`);
    return [match[1], match[2] === "true"];
  });
  assert.deepEqual(parsed.map(([key]) => key), outputKeys);
  assert.deepEqual(Object.fromEntries(parsed), expected);
};

const assertRejectedWithoutOutputs = (result) => {
  assert.notEqual(result.status, 0, "invalid classifier request must fail");
  assert.equal(result.stdout, "", "rejected requests must not emit successful outputs");
};

const withGitFixture = async (callback) => {
  const root = mkdtempSync(join(tmpdir(), "nuinuicad-classifier-"));
  try {
    const git = (args, input = "") => {
      const result = spawnSync("git", args, { cwd: root, input, encoding: "utf8" });
      assert.equal(result.status, 0, result.error?.message ?? result.stderr);
      return result.stdout.trimEnd();
    };

    git(["init", "--quiet", "--initial-branch=main"]);
    git(["config", "user.name", "Classifier Test"]);
    git(["config", "user.email", "classifier@example.invalid"]);
    const tree = git(["mktree"]);
    const commit = (parents, message) => {
      const args = ["commit-tree", tree];
      for (const parent of parents) args.push("-p", parent);
      args.push("-F", "-");
      return git(args, message);
    };
    const base = commit([], "fixture base\n");
    await callback({ root, git, tree, commit, base });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const makePullRequestCommits = ({
  fixture,
  headMessage,
  mergeMessage = "synthetic merge\n",
  base = fixture.base,
  headParents = [base],
  testedParents,
  checkout = true
}) => {
  const head = fixture.commit(headParents, headMessage);
  const tested = fixture.commit(testedParents ?? [base, head], mergeMessage);
  if (checkout) fixture.git(["checkout", "--quiet", "--detach", tested]);
  return { base, head, tested };
};

const prArgs = ({ head, base, tested }) => [
  "--pr-head", head,
  "--pr-base", base,
  "--tested-sha", tested
];

const requestedFlags = (tokens, automatic = flags()) => {
  const expected = { ...automatic };
  if (tokens.includes("full-node")) {
    expected.node = true;
    expected.full_node = true;
  }
  if (tokens.includes("parity")) expected.parity = true;
  if (tokens.includes("rust")) expected.rust = true;
  return expected;
};

test("classifier CLI: each nonempty CI-Verification subset is additive and normalized", async () => {
  await withGitFixture(async (fixture) => {
    for (let mask = 1; mask < 1 << verificationTokens.length; mask++) {
      const tokens = verificationTokens.filter((_, index) => (mask & (1 << index)) !== 0);
      const writtenOrder = [...tokens].reverse();
      const message = `Update CI contract\n\nCI-Verification:\t ${writtenOrder.join(" \t,  \t")} \t\n`;
      const commits = makePullRequestCommits({ fixture, headMessage: message });
      const result = runClassifierCli({
        cwd: fixture.root,
        paths: ["docs/ci.md"],
        args: prArgs(commits)
      });

      assertBooleanOutputs(result, requestedFlags(tokens));
      assert.match(result.stderr, new RegExp(`requested=${tokens.join(",")}`));
      assert.match(result.stderr, /automatic=node=false,full_node=false,vscode=false,rust=false,parity=false,workflow=false,unknown=false/);
      assert.match(result.stderr, /effective=node=(true|false),full_node=(true|false),vscode=(true|false),rust=(true|false),parity=(true|false),workflow=(true|false),unknown=(true|false)/);
      assert.match(result.stderr, new RegExp(`head=${commits.head}`));
      assert.match(result.stderr, new RegExp(`base=${commits.base}`));
      assert.match(result.stderr, new RegExp(`tested=${commits.tested}`));
      assert.doesNotMatch(result.stderr, /Update CI contract/);
    }
  });
});

test("classifier CLI: only the verified PR HEAD request is authoritative across follow-up commits", async () => {
  await withGitFixture(async (fixture) => {
    const first = makePullRequestCommits({
      fixture,
      headMessage: "PR head\n\nCI-Verification: full-node\n",
      mergeMessage: "Synthetic merge\n\nCI-Verification: parity\n"
    });
    const branchTip = fixture.commit([fixture.base], "Other branch\n\nCI-Verification: rust\n");
    fixture.git(["update-ref", "refs/heads/other-branch", branchTip]);
    let result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(first) });
    assertBooleanOutputs(result, requestedFlags(["full-node"]));

    const second = makePullRequestCommits({
      fixture,
      headMessage: "Follow-up with no request\n",
      headParents: [first.head],
      mergeMessage: "Merge inherited request?\n\nCI-Verification: rust\n"
    });
    assert.equal(
      fixture.git(["rev-list", "--parents", "-n", "1", second.head]).split(/\s+/)[1],
      first.head
    );
    assert.deepEqual(
      fixture.git(["rev-list", "--parents", "-n", "1", second.tested]).split(/\s+/).slice(1),
      [second.base, second.head]
    );
    result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(second) });
    assertBooleanOutputs(result, flags());

    const third = makePullRequestCommits({
      fixture,
      headMessage: "Follow-up request\n\nCI-Verification: parity\n",
      headParents: [second.head],
      mergeMessage: "Synthetic merge\n\nCI-Verification: rust\n"
    });
    assert.equal(
      fixture.git(["rev-list", "--parents", "-n", "1", third.head]).split(/\s+/)[1],
      second.head
    );
    assert.deepEqual(
      fixture.git(["rev-list", "--parents", "-n", "1", third.tested]).split(/\s+/).slice(1),
      [third.base, third.head]
    );
    result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(third) });
    assertBooleanOutputs(result, requestedFlags(["parity"]));
  });
});

test("classifier CLI: a reserved trailer before --- and trailing prose is rejected", async () => {
  await withGitFixture(async (fixture) => {
    const commits = makePullRequestCommits({
      fixture,
      headMessage: "Change\n\nCI-Verification: parity\n---\nordinary commit-message text\n"
    });
    const result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(commits) });
    assertRejectedWithoutOutputs(result);
  });
});

test("classifier CLI: a valid final trailer after --- in the message body is accepted", async () => {
  await withGitFixture(async (fixture) => {
    const commits = makePullRequestCommits({
      fixture,
      headMessage: "Change\n\n---\nBody text\n\nCI-Verification: parity\n"
    });
    const result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(commits) });
    assertBooleanOutputs(result, requestedFlags(["parity"]));
  });
});

test("classifier CLI: unrelated prose and trailers do not request checks", async () => {
  await withGitFixture(async (fixture) => {
    const commits = makePullRequestCommits({
      fixture,
      headMessage: "Document CI\n\nThe phrase CI-Verification: parity is not a trailer here.\n\nReviewed-by: Pattern Reviewer\nSigned-off-by: Classifier Test <classifier@example.invalid>\n"
    });
    const result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(commits) });
    assertBooleanOutputs(result, flags());
  });
});

test("classifier CLI: requested checks OR with UI, documentation, workflow, and Rust path flags", async () => {
  await withGitFixture(async (fixture) => {
    const cases = [
      ["src/components/Canvas.tsx", "full-node", flags({ node: true, vscode: true })],
      ["docs/ci.md", "parity", flags()],
      ["scripts/ci/new-helper.mjs", "rust", flags({ workflow: true })],
      ["rust-evaluator/src/lib.rs", "full-node, parity", flags({ rust: true })]
    ];

    for (const [path, request, automatic] of cases) {
      const tokens = request.split(/,\s*/);
      const commits = makePullRequestCommits({
        fixture,
        headMessage: `Change\n\nCI-Verification: ${request}\n`
      });
      const result = runClassifierCli({ cwd: fixture.root, paths: [path], args: prArgs(commits) });
      assertBooleanOutputs(result, requestedFlags(tokens, automatic));
    }
  });
});

test("classifier CLI: explicit requests are validated with full fallback and --full", async () => {
  await withGitFixture(async (fixture) => {
    const valid = makePullRequestCommits({
      fixture,
      headMessage: "Unknown path request\n\nCI-Verification: parity\n"
    });
    const fallback = flags({ node: true, full_node: true, vscode: true, rust: true, parity: true, unknown: true });
    let result = runClassifierCli({ cwd: fixture.root, paths: ["unknown-path"], args: prArgs(valid) });
    assertBooleanOutputs(result, requestedFlags(["parity"], fallback));

    result = runClassifierCli({ cwd: fixture.root, paths: ["../outside"], args: prArgs(valid) });
    assertBooleanOutputs(result, requestedFlags(["parity"], fallback));

    const malformed = makePullRequestCommits({
      fixture,
      headMessage: "Malformed full request\n\nCI-Verification: parity, shell\n"
    });
    result = runClassifierCli({ cwd: fixture.root, paths: ["unknown-path"], args: ["--full", ...prArgs(malformed)] });
    assertRejectedWithoutOutputs(result);
  });
});

test("classifier CLI: malformed or misplaced reserved trailer lines fail closed", async () => {
  const invalidMessages = [
    "Change\n\nCI-Verification:\n",
    "Change\n\nCI-Verification:   \t\n",
    "Change\n\nCI-Verification: , parity\n",
    "Change\n\nCI-Verification: parity,\n",
    "Change\n\nCI-Verification: parity,,rust\n",
    "Change\n\nCI-Verification: parity parity\n",
    "Change\n\nCI-Verification: parity, parity\n",
    "Change\n\nCI-Verification: unknown\n",
    "Change\n\nCI-Verification: Full-Node\n",
    "Change\n\nCI-Verification: full-node; parity\n",
    "Change\n\nCI-Verification: full-node parity\n",
    "Change\n\nCI-Verification:parity\n",
    "Change\n\nCI-Verification=parity\n",
    "Change\n\nCI-Verification parity\n",
    "Change\n\nci-verification: parity\n",
    "Change\n\nCI-Verification\u00a0: parity\n",
    "Change\n\n CI-Verification: parity\n",
    "Change\n\n\tCI-Verification: parity\n",
    "CI-Verification: parity\n\nChange continues below the trailer\n",
    "Change\n\nCI-Verification: parity\n rust\n",
    "Change\n\nCI-Verification: parity; $(touch /tmp/should-not-run)\n",
    "Change\n\nCI-Verification: parity || true\n",
    "Change\n\nCI-Verification: $GITHUB_ENV\n",
    "Change\n\nCI-Verification: --full\n"
  ];

  await withGitFixture(async (fixture) => {
    for (const message of invalidMessages) {
      const commits = makePullRequestCommits({ fixture, headMessage: message });
      const result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(commits) });
      assertRejectedWithoutOutputs(result);
      assert.doesNotMatch(result.stderr, /should-not-run/);
    }

    const duplicateKey = makePullRequestCommits({
      fixture,
      headMessage: "Change\n\nCI-Verification: parity\nCI-Verification: rust\n"
    });
    assertRejectedWithoutOutputs(runClassifierCli({
      cwd: fixture.root,
      paths: ["docs/ci.md"],
      args: ["--full", ...prArgs(duplicateKey)]
    }));
  });
});

test("classifier CLI: duplicate, missing, unknown, and invalid arguments fail closed", async () => {
  await withGitFixture(async (fixture) => {
    const commits = makePullRequestCommits({
      fixture,
      headMessage: "Change\n\nCI-Verification: rust\n"
    });
    const invalidArgs = [
      ["--unknown"],
      ["--full", "--full"],
      ["--pr-head", commits.head],
      ["--pr-head"],
      ["--pr-head", commits.head, "--pr-base", commits.base],
      [...prArgs(commits), "--tested-sha", commits.tested],
      ["--pr-head", "not-a-sha", "--pr-base", commits.base, "--tested-sha", commits.tested],
      ["--pr-head", "0".repeat(40), "--pr-base", commits.base, "--tested-sha", commits.tested],
      ["--pr-head", commits.head, "--pr-base", commits.base, "--tested-sha", "".padStart(40, "0")]
    ];
    for (const args of invalidArgs) {
      assertRejectedWithoutOutputs(runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args }));
    }
  });
});

test("classifier CLI: PR identity requires commit objects, matching checkout, and ordered parents", async () => {
  await withGitFixture(async (fixture) => {
    const commits = makePullRequestCommits({
      fixture,
      headMessage: "Change\n\nCI-Verification: parity\n"
    });
    const alternateBase = fixture.commit([], "alternate base\n");
    const alternateHead = fixture.commit([fixture.base], "alternate head\n");
    const wrongBaseMerge = fixture.commit([alternateBase, commits.head], "wrong base\n");
    const wrongHeadMerge = fixture.commit([fixture.base, alternateHead], "wrong head\n");
    const wrongOrderMerge = fixture.commit([commits.head, fixture.base], "wrong parent order\n");
    const oneParentMerge = fixture.commit([fixture.base], "one parent\n");
    const threeParentMerge = fixture.commit([fixture.base, commits.head, alternateHead], "three parents\n");

    const invalidParents = [
      { name: "incorrect base parent", tested: wrongBaseMerge },
      { name: "incorrect head parent", tested: wrongHeadMerge },
      { name: "incorrect parent order", tested: wrongOrderMerge },
      { name: "one parent", tested: oneParentMerge },
      { name: "three parents", tested: threeParentMerge }
    ];
    for (const invalid of invalidParents) {
      const identity = { base: fixture.base, head: commits.head, tested: invalid.tested };
      fixture.git(["checkout", "--quiet", "--detach", identity.tested]);
      assert.equal(fixture.git(["rev-parse", "--verify", "HEAD"]), identity.tested, invalid.name);
      const result = runClassifierCli({
        cwd: fixture.root,
        paths: ["docs/ci.md"],
        args: prArgs(identity)
      });
      assertRejectedWithoutOutputs(result);
      assert.match(result.stderr, /Tested commit parents do not match PR base and head/, invalid.name);
    }

    fixture.git(["checkout", "--quiet", "--detach", commits.tested]);
    const nonCommit = runClassifierCli({
      cwd: fixture.root,
      paths: ["docs/ci.md"],
      args: prArgs({ ...commits, head: fixture.tree })
    });
    assertRejectedWithoutOutputs(nonCommit);
    assert.match(nonCommit.stderr, /PR head SHA is not a commit/);

    const invalidSha = runClassifierCli({
      cwd: fixture.root,
      paths: ["docs/ci.md"],
      args: prArgs({ ...commits, head: "f".repeat(40) })
    });
    assertRejectedWithoutOutputs(invalidSha);

    const wrongCheckout = fixture.commit([fixture.base, commits.head], "other tested commit\n");
    fixture.git(["checkout", "--quiet", "--detach", wrongCheckout]);
    const wrongCheckoutResult = runClassifierCli({
      cwd: fixture.root,
      paths: ["docs/ci.md"],
      args: prArgs(commits)
    });
    assertRejectedWithoutOutputs(wrongCheckoutResult);
    assert.match(wrongCheckoutResult.stderr, /Checkout HEAD does not match tested SHA/);
  });
});

test("classifier CLI: main-push invocation ignores PR HEAD trailers", async () => {
  await withGitFixture(async (fixture) => {
    makePullRequestCommits({
      fixture,
      headMessage: "Malformed HEAD request\n\nCI-Verification: parity, invalid\n",
      mergeMessage: "Malformed merge request\n\nCI-Verification: rust, invalid\n"
    });
    const result = runClassifierCli({ cwd: fixture.root, paths: ["src/components/Canvas.tsx"] });
    assertBooleanOutputs(result, flags({ node: true, vscode: true }));
  });
});

test("CI workflow sends complete PR identity to both classifier paths", () => {
  const workflow = readFileSync(workflowPath, "utf8");
  const classifyStart = workflow.indexOf("      - name: Check whitespace and classify changes\n");
  const classifyEnd = workflow.indexOf("      - name: Upload structured test results\n", classifyStart);
  assert.notEqual(classifyStart, -1);
  assert.notEqual(classifyEnd, -1);
  const step = workflow.slice(classifyStart, classifyEnd);

  assert.match(step, /EVENT_NAME: \$\{\{ github\.event_name \}\}/);
  assert.match(step, /PR_HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(step, /PR_BASE_SHA: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/);
  assert.match(step, /set --\n          if \[\[ "\$EVENT_NAME" == "pull_request" \]\]/);
  assert.match(step, /if \[\[ "\$EVENT_NAME" == "pull_request" \]\]/);
  assert.match(step, /set -- --pr-head "\$PR_HEAD_SHA" --pr-base "\$PR_BASE_SHA" --tested-sha "\$GITHUB_SHA"/);
  assert.match(step, /classifyChanges\.mjs "\$@"/);
  assert.match(step, /classifyChanges\.mjs --full "\$@"/);
  assert.match(step, /git diff --no-renames --name-only -z "\$BASE_SHA" "\$GITHUB_SHA"/);
});

test("#2264: the observed Refs-adjacent request equals its canonical Git trailer", async () => {
  await withGitFixture(async (fixture) => {
    const subject = "ci: verify the actual Parity worker Rust executables";
    const expected = requestedFlags(verificationTokens);
    let canonical;
    for (const separator of ["\n\n", "\n"]) {
      const commits = makePullRequestCommits({
        fixture,
        headMessage: `${subject}\n\nRefs #2253${separator}CI-Verification: full-node, parity, rust\n`,
        mergeMessage: "Synthetic merge\n\nCI-Verification: parity\n"
      });
      const result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(commits) });
      assertBooleanOutputs(result, expected);
      assert.match(result.stderr, /requested=full-node,parity,rust/);
      if (canonical === undefined) canonical = result.stdout;
      else assert.equal(result.stdout, canonical);
    }
  });
});

test("#2264: exact compatibility forms retain normalized subsets and additive outputs", async () => {
  await withGitFixture(async (fixture) => {
    for (let mask = 1; mask < 8; mask++) {
      const selected = verificationTokens.filter((_token, index) => mask & (1 << index));
      const value = [...selected].reverse().join(" , \t");
      for (const tail of ["", "\n", "\n\t \n\n"]) {
        const commits = makePullRequestCommits({ fixture,
          headMessage: `Check pipeline\n\n\nRefs #2264 \t\nCI-Verification: \t${value} \t${tail}` });
        const automatic = flags({ node: true, vscode: true });
        const result = runClassifierCli({ cwd: fixture.root, paths: ["src/components/Canvas.tsx"], args: prArgs(commits) });
        assertBooleanOutputs(result, requestedFlags(selected, automatic));
        assert.match(result.stderr, new RegExp(`requested=${selected.join(",")} `));
      }
    }
    const commits = makePullRequestCommits({ fixture,
      headMessage: "Check fallback\n\nRefs #2264\nCI-Verification: parity\n" });
    assertBooleanOutputs(runClassifierCli({ cwd: fixture.root, paths: ["unknown-path"], args: ["--full", ...prArgs(commits)] }),
      flags({ node: true, full_node: true, vscode: true, rust: true, parity: true, unknown: true }));
  });
});

test("#2264: adjacent compatibility must not accept prose, dividers, quotes, or malformed requests", async () => {
  await withGitFixture(async (fixture) => {
    for (const message of [
      "--- Patch summary\n\nRefs #6\nCI-Verification: parity\n",
      "---\tPatch summary\n\nRefs #6\nCI-Verification: parity\n",
      "---\rPatch summary\n\nRefs #6\nCI-Verification: parity\n",
      "Subject\n\nOther text\nCI-Verification: parity\n",
      "Subject\n\nRefs #0\nCI-Verification: parity\n",
      "Subject\n\nRefs  #6\nCI-Verification: parity\n",
      "Subject\n\nrefs #6\nCI-Verification: parity\n",
      "Subject\n\n Refs #6\nCI-Verification: parity\n",
      "Subject\n\nRefs #6\nCI-Verification: parity\ncontinued",
      "Subject\n\nProse\nRefs #6\nCI-Verification: parity\n",
      "Subject\n\nRefs #6\nCI-Verification: parity\nCI-Verification: rust\n",
      "Subject\n\nRefs #6\nCI-Verification: parity, parity\n",
      "Subject\n\nRefs #6\nCI-Verification: parity, unknown-token-sentinel\n",
      "Subject\n\nRefs #6\nci-verification: parity\n",
      "Subject\n\nRefs #6\nCI-Verification=parity\n",
      "Subject\n\nRefs #6\nCI-Verification: parity\n---\nBody",
      "---\n\nRefs #6\nCI-Verification: parity\n",
      "> Subject\n\nRefs #6\nCI-Verification: parity\n",
      "    Subject\n\nRefs #6\nCI-Verification: parity\n",
      "```text\n\nRefs #6\nCI-Verification: parity\n",
      "~~~\n\nRefs #6\nCI-Verification: parity\n~~~"
    ]) {
      const commits = makePullRequestCommits({ fixture, headMessage: message });
      const result = runClassifierCli({ cwd: fixture.root, paths: ["docs/ci.md"], args: prArgs(commits) });
      assertRejectedWithoutOutputs(result);
      assert.doesNotMatch(result.stderr, /unknown-token-sentinel|Other text/);
    }
  });
});
