import { configDefaults, defineConfig } from "vitest/config";
import type { VitestPluginContext } from "vitest/node";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
const weightedFullNodeSequencer = process.env.NUINUICAD_WEIGHTED_FULL_NODE === "1"
  ? (await import("./scripts/ci/weightedFullNodeSequencer")).WeightedFullNodeSequencer
  : undefined;

const junitOutputFile = process.env.VITEST_JUNIT_OUTPUT_FILE?.trim();
const runPerformanceSuites = process.env.VITE_RUN_PERFORMANCE_GATES === "1";
const runBenchmarkSuites = process.env.VITE_RUN_BENCHMARK_SUITES === "1";
const performanceSuiteGlobs = ["**/*.performance.test.ts", "**/*.performance.test.tsx"];
const benchmarkSuiteGlobs = ["**/*.benchmark.test.ts", "**/*.benchmark.test.tsx"];
const junitReporterPlugin = junitOutputFile
  ? {
      name: "nuinuicad-junit-reporter",
      configureVitest: ({ project }: VitestPluginContext) => {
        project.config.reporters.push(["junit", {}]);
      }
    }
  : null;

export default defineConfig({
  plugins: [react(), ...(junitReporterPlugin ? [junitReporterPlugin] : [])],
  clearScreen: false,
  resolve: {
    alias: {
      vscode: resolve("vscode-extension/src/vscode-test-module.ts")
    }
  },
  server: {
    port: 5173,
    strictPort: true
  },
  build: {
    target: "es2022",
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 10
            }
          ]
        }
      }
    }
  },
  test: {
    ...(weightedFullNodeSequencer ? { sequence: { sequencer: weightedFullNodeSequencer } } : {}),
    environment: "jsdom",
    globals: true,
    globalSetup: "./test/rustStdioGlobalSetup.ts",
    setupFiles: "./src/test/setup.ts",
    exclude: [
      ...configDefaults.exclude,
      "**/*.browser.test.ts",
      // Native node:test SDK/runtime suites use the documented TSX runner with real WASM/Chromium, not jsdom.
      "packages/sdk/test/hand.test.ts",
      "packages/pattern-runtime/test/worker.test.ts",
      "packages/pattern-runtime/test/part-reuse.test.ts",
      "packages/pattern-runtime/test/source-sites.test.ts",
      "packages/pattern-runtime/test/source-worker.test.ts",
      ...(runPerformanceSuites ? [] : performanceSuiteGlobs),
      ...(runBenchmarkSuites ? [] : benchmarkSuiteGlobs)
    ],
    ...(junitOutputFile
      ? {
          outputFile: { junit: junitOutputFile }
        }
      : {})
  }
});
