import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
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


// The preview compiler is loaded only by the explicit TS Canvas command.
// Keep its compiler libraries in its own bounded distribution, never in the
// user's workspace. SDK source is captured from the same build revision.
const runtimeDirectory = resolve(outputDirectory,"pattern-runtime");
// This dedicated generated distribution must not keep a stale platform
// binary, standard library file, or WASM from an earlier source revision.
rmSync(runtimeDirectory,{recursive:true,force:true});
mkdirSync(runtimeDirectory,{recursive:true});
const sdkNames=["binding.ts","geometry.ts","index.ts","development.ts","part-reuse.ts","demand.ts","demand-wire.ts","demand-path-data.ts","named-target.ts"];
const sdk=Object.fromEntries(sdkNames.map(file=>[file,readFileSync(resolve(repositoryRoot,"packages/sdk/src",file),"utf8")]));
await build({
  entryPoints:[resolve(repositoryRoot,"packages/pattern-runtime/src/compiler.ts")],
  bundle:true,platform:"node",format:"esm",target:"node20",external:["esbuild","typescript"],
  define:{__NUI_PACKAGED_SDK__:JSON.stringify(sdk)},outfile:resolve(runtimeDirectory,"compiler.mjs"),
});
const packageRoot=(name)=>dirname(fileURLToPath(import.meta.resolve(name+"/package.json")));
const copyPackage=(name,files)=>{
  const source=packageRoot(name),destination=resolve(runtimeDirectory,"node_modules",name);
  for(const file of files){
    const target=join(destination,file);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(source,file),target);
  }
};
const tsRoot=packageRoot("typescript");
copyPackage("typescript",["package.json","LICENSE.txt","ThirdPartyNoticeText.txt","lib/typescript.js",...readdirSync(join(tsRoot,"lib")).filter(file=>/^lib\..*\.d\.ts$/.test(file)).map(file=>"lib/"+file)]);
copyPackage("esbuild",["package.json","LICENSE.md","lib/main.js"]);
const nativePackage="@esbuild/"+process.platform+"-"+process.arch;
copyPackage(nativePackage,["package.json",process.platform==="win32"?"esbuild.exe":"bin/esbuild"]);
await build({entryPoints:[resolve(repositoryRoot,"src/vscode/typeScriptCanvas.ts")],bundle:true,platform:"browser",format:"iife",target:"es2022",
  jsx:"automatic",define:{...webviewEnvironmentDefines,"process.env.NODE_ENV":JSON.stringify("production")},loader:{".css":"css"},outfile:resolve(outputDirectory,"pattern-webview/webview.js")});
