// @vitest-environment node

import assert from "node:assert/strict";
import { test } from "vitest";
import { inspectPatternIdentity, preparePattern, type PatternSnapshot } from "../../packages/pattern-runtime/src/compiler";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { preparePairedDragFixture } from "../../scripts/performance/preparePairedDragFixture";

test("fixed drag fixture is admitted by ordinary TS preview compiler and its root-authored old nui module compiles",async()=>{
  const fixture=preparePairedDragFixture(),entry={file:"imported-root.ts",exportName:"view"};
  const snapshot:PatternSnapshot={projectId:"paired-drag-fixture",revision:"paired-drag-fixture",dependencies:[],files:fixture.typescriptFiles.map(([path,text])=>({path,text}))};
  const prepared=await preparePattern(snapshot,entry,{...inspectPatternIdentity(snapshot,entry),trusted:true},{canvasPreview:true});
  assert(prepared.sourceSites);assert.equal(prepared.selective,undefined,"ordinary route only");
  // Local module body syntax is independently admitted without pretending a
  // single-file compiler has resolved the imported 256-panel workspace.
  const old=fixture.legacyFiles[0][1],moduleStart=old.indexOf("module MotionBody()");
  const compiled=compileFreshCanonicalText("nui 1\n"+old.slice(moduleStart),true,true);
  assert.deepEqual(compiled.diagnostics,[]);
});
