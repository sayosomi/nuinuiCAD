import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const buildScript = resolve(repositoryRoot, "scripts/vscode/build.mjs");
const extensionBundle = resolve(repositoryRoot, "vscode-extension/dist/extension.js");

beforeAll(async () => {
  await new Promise<void>((resolveBuild, rejectBuild) => {
    execFile(process.execPath, [buildScript], { cwd: repositoryRoot }, (error, stdout, stderr) => {
      if (error) {
        rejectBuild(new Error(`build:vscode failed: ${stderr || stdout || error.message}`));
        return;
      }
      resolveBuild();
    });
  });
});

describe("VS Code extension build", () => {
  it("packages the locked SDK compiler and its actual native bundler", async () => {
    const compiler=resolve(repositoryRoot,"vscode-extension/dist/pattern-runtime/compiler.mjs");
    const code=`import { inspectCanvasEntries, inspectPatternIdentity, preparePattern, discoverFormalOutput, prepareFormalComputation, formalComputationAuthority } from ${JSON.stringify(pathToFileURL(compiler).href)};
const source={projectId:'packaging',revision:'1',dependencies:[],files:[{path:'entry.ts',text:'import {canvas,definePart,point} from "@nuinuicad/sdk";const p=definePart(()=>({p:point(2,3)}));export const view=canvas({draw:()=>p({})});'}]};
const entry={file:'entry.ts',exportName:'view'};
if(inspectCanvasEntries(source,'entry.ts').join()!=='view')throw Error('preview discovery');
const pattern=await preparePattern(source,entry,{...inspectPatternIdentity(source,entry),trusted:true},{canvasPreview:true});
if(!pattern.canvasPreview||!pattern.bundle.length||!pattern.sourceSites)throw Error('packaged compiler failed');
const selectedOutput={kind:'formal-output',id:'explicit-owner',root:{file:'formal.ts',exportName:'Selected'}};
const state=()=>({projectId:'packaging',revision:'1',trusted:true,permitted:true,selectedOutput,read:file=>{
if(file!=='formal.ts')throw Error('unexpected saved dependency');
return {saved:true,text:'import {definePart,point} from "@nuinuicad/sdk";export const Selected=definePart({draw:()=>({drawing:{p:point(2,3)}})});'};
}});
const discovery=discoverFormalOutput(selectedOutput,state());
const formal=await prepareFormalComputation(discovery,state);
if(formal.exportEligible||!formal.execution.selective||formal.execution.sourceSites||!formalComputationAuthority(formal,state()))throw Error('packaged private formal preparation failed');`;
    await new Promise<void>((resolveCheck,rejectCheck)=>execFile(process.execPath,["--input-type=module","--eval",code],{cwd:repositoryRoot},(error,stdout,stderr)=>error?rejectCheck(new Error(stderr||stdout||error.message)):resolveCheck()));
  });

  it("replaces Vite-only environment accesses in the Node extension bundle", async () => {
    const source = await readFile(extensionBundle, "utf8");
    expect(source).not.toMatch(
      /(?:import\.meta|import_meta\d*)\.env\.(?:DEV|VITE_EVALUATION_ENGINE)\b/
    );
  });
});
