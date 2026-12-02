import assert from "node:assert/strict";
import test from "node:test";

import { classifyChangedPaths } from "./classifyChanges.mjs";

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
