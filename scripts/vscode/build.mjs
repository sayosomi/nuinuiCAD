import { build } from "esbuild";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outputDirectory = resolve(repositoryRoot, "vscode-extension/dist");
mkdirSync(outputDirectory, { recursive: true });

const extensionEnvironmentDefines = {
  __NUI_RESVG_WASM__: JSON.stringify(readFileSync(new URL(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm"))).toString("base64")),
  "import.meta.env.VITE_EVALUATION_ENGINE": "undefined",
  "import.meta.env.DEV": "false"
};

const webviewEnvironmentDefines = {
  "import.meta.env.VITE_EVALUATION_ENGINE": "\"rust\"",
  "import.meta.env.DEV": "false",
  // Vite supplies HMR in development; the shipped IIFE has no hot context.
  "import.meta.hot": "undefined"
};

await build({
  entryPoints: [resolve(repositoryRoot, "vscode-extension/src/extensionEntry.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["vscode"],
  define: extensionEnvironmentDefines,
  outfile: resolve(outputDirectory, "extension.js")
});

await build({
  entryPoints: [resolve(repositoryRoot, "src/vscode/main.tsx")],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  define: webviewEnvironmentDefines,
  loader: { ".css": "css" },
  outfile: resolve(outputDirectory, "webview.js")
});
