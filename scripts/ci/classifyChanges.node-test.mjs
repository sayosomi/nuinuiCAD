import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { classifyChangedPaths } from "./classifyChanges.mjs";

const classifierCliPath = fileURLToPath(new URL("./classifyChanges.mjs", import.meta.url));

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
