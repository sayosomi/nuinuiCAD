import { describe, expect, it } from "vitest";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { mocks, emitDocumentChange } from "./extensionTestFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { type CompiledDslDocument, canonicalRetainedTransformationPlansMatch } from "@nuinuicad/nui-language";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";

const requireExecutable = (compiled: CompiledDslDocument) => {
  if (!isLastGoodDslDocument(compiled)) throw Error("Expected executable draft projection");
  return compiled;
};

const polarScenario = (name: string, construction = "polar", args = "start: <?>, angle: 0, length: 10") => [
  "nui 1", "module Shape() {",
  "  point top = coordinate(x:0,y:10)", "  point bottom = coordinate(x:0,y:0)",
  "  point Before = coordinate(x:31,y:32)", "  namespace highlight {",
  "    point point = between(start: top, end: bottom, ratio: 0.6)",
  `    line ${name} = ${construction}(${args})`, "    point Tail = coordinate(x:21,y:22)",
  "  }", "}", "example {", "  instance Demo = Shape()", "}"
].join("\n");

describe("#2954 registered Source Pick on incomplete Module snippets", () => {
  it.each(["", "top", "Different"])("keeps independent points and starts polar from its exact slot (%s)", async name => {
    const raw = polarScenario(name);
    const from = raw.indexOf("<?>");
    await setupNative(raw, from, "<?>", async ({ runAndWaitForPickStart, replies, emit, patches, doc, currentDraftAt, rust, undo, pickListenerCount, waitForPickRetirement, acknowledge }) => {
      const initial = await currentDraftAt(from);
      const compiled = requireExecutable(initial.compiled.unassignedReferenceDraft!.compiled);
      const sourceErrors = initial.compiled.diagnostics.filter(item => item.severity === "error").map(item => item.code);
      expect(sourceErrors).toContain("unassigned-geometry-reference");
      expect(sourceErrors.includes("module-geometry-type-mismatch")).toBe(name === "top");
      const evaluated = evaluationPayloadToResult(await rust.evaluate(compiled.document!.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
      const values = [...evaluated.computedGeometry.values()];
      for (const [pointName, x, y] of [["top", 0, 10], ["bottom", 0, 0], ["Before", 31, 32], ["Tail", 21, 22]] as const) {
        expect(values.find(item => item.name === pointName)).toMatchObject({ kind: "point", x, y });
      }
      if (name === "top") expect(values.some(item => item.name === "point")).toBe(false);
      else expect(values.find(item => item.name === "point")).toMatchObject({ kind: "point", x: 0, y: 4 });
      expect(evaluated.errors).toEqual([]);
      const idle = pickListenerCount();
      const pick = await runAndWaitForPickStart().then(publication=>{
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Missing registered Pick: " + JSON.stringify(mocks.showErrorMessage.mock.calls));
        return result;
      });
      const target = pick.candidateReferences.find(ref => sourceReferenceText(ref, true)?.endsWith("bottom"));
      expect(target).toBeDefined();
      const retired = waitForPickRetirement(idle);
      await emit(pick);
      if (name === "top") {
        await emit({ ...pick, status: "confirmed", resultKind: "geometry", references: [target!] }); await retired;
        // Same-name type error must not be silently repaired by selecting a point.
        expect(doc.getText()).toBe(raw);
        expect(patches).toEqual([]);
        const againIdle = pickListenerCount();
        const previousRequests = replies().filter(x => x.type === "referencePickStartRequest").length;
        const again = await runAndWaitForPickStart().then(publication=>{
          const requests = replies().filter(message => message.type === "referencePickStartRequest"); expect(requests.at(-1)).toBe(publication);
          const result = requests.at(-1)?.graphSnapshot?.result;
          if (requests.length <= previousRequests || result?.status !== "started") throw Error("Missing reopened Pick");
          return result;
        });
        const againRetired = waitForPickRetirement(againIdle); await emit(again);
        await emit({ ...again, status: "canceled" }); await againRetired;
        expect(patches).toEqual([]);
        // The fixture begins with a saved document. A live independent edit
        // must also rebuild the draft, rather than reusing its old Canvas.
        const changed = raw.replace("x:31,y:32", "x:51,y:52");
        doc.setSourceText(changed); doc.version++; emitDocumentChange(doc);
        await acknowledge();
        const edited = (await currentDraftAt(changed.indexOf("<?>"))).compiled;
        expect(edited.diagnostics.some(item=>item.code==="module-geometry-type-mismatch")).toBe(true);
        const moved = requireExecutable(edited.unassignedReferenceDraft!.compiled);
        const actual = evaluationPayloadToResult(await rust.evaluate(moved.document!.elements,
          buildEvaluationOptions({compiledDocument:moved,evaluationLimitIndex:undefined})));
        expect(actual.errors).toEqual([]);
        expect([...actual.computedGeometry.values()].find(item=>item.name==="Before")).toMatchObject({kind:"point",x:51,y:52});
        expect([...actual.computedGeometry.values()].some(item=>item.name==="point")).toBe(false);
      } else {
        await emit({ ...pick, status: "confirmed", resultKind: "geometry", references: [target!] }); await retired;
        expect(doc.getText()).toBe(raw.slice(0, from) + sourceReferenceText(target!, true) + raw.slice(from + 3));
        expect(patches).toHaveLength(1);
        await undo();
        expect(doc.getText()).toBe(raw);
      }
    });
  }, 20000);
  it("retains independent coordinates after a saved draft edit and restores only the legal dependency closure", async () => {
    const raw = polarScenario("Different").replace("    point Tail", [
      "    path Dep = from(source: Different)", "    point Transitive = onLine(from: Dep#start, distance: 3)",
      "    point Tail"
    ].join("\n"));
    const from = raw.indexOf("<?>");
    await setupNative(raw, from, "<?>", async ({ runAndWaitForPickStart, emit, patches, doc, editor, currentDraftAt, currentCompleted, rust, undo, pickListenerCount, waitForPickRetirement, acknowledge }) => {
      const changed = raw.replace("x:31,y:32", "x:41,y:42");
      doc.setSourceText(changed); doc.version++; emitDocumentChange(doc);
      const offset = changed.indexOf("<?>");
      Object.assign(editor.selection, { anchor: doc.positionAt(offset), active: doc.positionAt(offset + 3), start: doc.positionAt(offset), end: doc.positionAt(offset + 3), isEmpty: false });
      editor.selections = [editor.selection];
      await acknowledge();
      const draft = await currentDraftAt(offset);
      const visible = requireExecutable(draft.compiled.unassignedReferenceDraft!.compiled);
      const before = evaluationPayloadToResult(await rust.evaluate(visible.document!.elements,
        buildEvaluationOptions({ compiledDocument: visible, evaluationLimitIndex: undefined })));
      expect(before.errors).toEqual([]);
      expect([...before.computedGeometry.values()].find(item => item.name === "Before")).toMatchObject({ kind: "point", x: 41, y: 42 });
      expect([...before.computedGeometry.values()].map(item => item.name)).not.toContain("Dep");
      expect([...before.computedGeometry.values()].map(item => item.name)).not.toContain("Transitive");
      const idle = pickListenerCount();
      const pick = await runAndWaitForPickStart().then(publication=>{
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Missing registered Pick after edit");
        return result;
      });
      const selected = pick.candidateReferences.find(ref => sourceReferenceText(ref, true)?.endsWith("bottom"));
      expect(selected).toBeDefined();
      const retired = waitForPickRetirement(idle); await emit(pick);
      await emit({ ...pick, status: "confirmed", resultKind: "geometry", references: [selected!] }); await retired;
      const expected = changed.slice(0, offset) + sourceReferenceText(selected!, true) + changed.slice(offset + 3);
      expect(doc.getText()).toBe(expected);
      expect(patches).toHaveLength(1);
      const completed = await currentCompleted(expected);
      const after = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
      expect(after.errors).toEqual([]);
      expect([...after.computedGeometry.values()].find(item => item.name === "Transitive")).toMatchObject({ kind: "point", x: 3, y: 0 });
      expect([...after.computedGeometry.values()].find(item => item.name === "Before")).toEqual([...before.computedGeometry.values()].find(item => item.name === "Before"));
      await undo(); expect(doc.getText()).toBe(changed);
    });
  }, 20000);

});

import snippets from "../../test/fixtures/issue2954/snippets.json";

const independentSnippetGeometry = [
  "point A = coordinate(x:0,y:0)", "point B = coordinate(x:20,y:0)", "point C = coordinate(x:20,y:20)",
  "point D = coordinate(x:0,y:20)", "point Mid = coordinate(x:10,y:0)", "point Beyond = coordinate(x:30,y:0)",
  "point RoundStart = coordinate(x:10,y:7.5)", "line Rail = segment(start:A,end:B)",
  "line Cross = segment(start:(10,-10),end:(10,10))", "curve Round = bezier(start:A,end:B,startAngle:90,startLength:10,endAngle:270,endLength:10)",
  "point KeepBefore = coordinate(x:99,y:98)"
];
type CoupledFixture = "move"|"edge"|"chain"|"reader";
const scopedSnippet = (snippet: string, mixed = false, sandwich = false, coupled?:CoupledFixture) => [
  "nui 1", "module Shape() {", "  namespace Work {",
  ...independentSnippetGeometry.map(line => "    " + line), ...(mixed ? ["    line Spare=segment(start:(40,40),end:(50,40))","    move Spare(from:(40,40),to:(40,45))","    point PriorReader=onLine(from:Spare#start,distance:2)","    line AfterSpare=segment(start:(60,60),end:(70,60))"] : []), ...snippet.split("\n").map(line => "    " + line),
  ...(mixed ? coupled==="move" ? ["    line Late=segment(start:(80,80),end:(90,80))",
    "    move [AfterSpare,Late](from:(60,60),to:(60,65))"] : coupled ? [
    "    line Late=segment(start:(65,50),end:(65,70))","    edge [AfterSpare#end,Late#start](index:0)",
    ...(coupled==="chain"?["    line Extra=segment(start:(100,100),end:(110,100))","    move [Late,Extra](from:(0,0),to:(0,5))"]:coupled==="reader"?[
      "    point LaterReader=onLine(from:Late#start,distance:1)",
      "    point FixedDest=coordinate(x:65,y:66)",
      "    line Extra=segment(start:(100,100),end:(110,100))","    move Extra(from:LaterReader,to:FixedDest)"
    ]:[])
  ] : ["    move AfterSpare(from:(60,60),to:(60,65))"] : []),
  ...(sandwich ? ["    move Spare(from:(40,40),to:(40,43))"] : []),
  "    point KeepTail = coordinate(x:97,y:96)", "  }", "}", "example {", "  instance Demo = Shape()", "}"
].join("\n");

const permutations=(values:number[]):number[][]=>values.length?values.flatMap((value,i)=>permutations(values.filter((_,j)=>j!==i)).map(rest=>[value,...rest])):[[]];
const orderedCases=(source:typeof snippets,mixed:boolean)=>source.flatMap(snippet=>
  permutations(snippet.picks.map((_,i)=>i)).map(order=>({snippet,initial:order[0]!,mixed,order})));
const snippetCases=orderedCases(snippets,false);
const mixedCases=orderedCases(snippets.filter(snippet=>["edge","extend","move","mirrorMove"].includes(snippet.id)),true);
const priorTargetCase={snippet:{...snippets.find(s=>s.id==="move")!,id:"move-prior-target",picks:["Spare","A","D"]},
  initial:2,mixed:true,order:[2,1,0]};
const laterTargetCase={snippet:{...snippets.find(s=>s.id==="move")!,id:"move-later-target",picks:["AfterSpare","A","D"]},
  initial:2,mixed:true,order:[2,1,0]};
const sandwichCase={snippet:{...priorTargetCase.snippet,id:"move-sandwich-target"},initial:2,mixed:true,order:[2,1,0]};
const coupledModes:CoupledFixture[]=["move","edge","chain","reader"];
const coupledCases=coupledModes.flatMap(coupled=>mixedCases.map(x=>({...x,coupled})));
const coupledTargets=coupledModes.map(coupled=>({...laterTargetCase,coupled,
  snippet:{...laterTargetCase.snippet,id:"move-coupled-"+coupled+"-target"}}));

describe("#2954 all 29 saved snippet expansions / every physical slot", () => {
  it("has exactly the contracted 61 physical locations independent of Tab stops", () => {
    expect(snippets).toHaveLength(29);
    expect(snippets.reduce((count,snippet)=>count+snippet.picks.length,0)).toBe(61);
    expect(snippetCases).toHaveLength(122);
    expect(mixedCases).toHaveLength(16);
    for (const snippet of snippets) expect([...snippet.source.matchAll(/<\?>/g)]).toHaveLength(snippet.picks.length);
  });

  it.each([...[...snippetCases,...mixedCases,priorTargetCase,laterTargetCase,sandwichCase].map(x=>({...x,coupled:undefined as CoupledFixture|undefined})),...coupledCases,...coupledTargets])("opens and confirms $snippet.id physical slot $initial mixed $mixed order $order coupled $coupled", async ({ snippet, initial, mixed, order, coupled }) => {
    const sandwich = snippet.id==="move-sandwich-target";
    const raw = scopedSnippet(snippet.source,mixed,sandwich,coupled);
    const selectsLater=snippet.id==="move-later-target"||snippet.id.startsWith("move-coupled-");
    const original = [...raw.matchAll(/<\?>/g)].map(marker => marker.index!);
    await setupNative(raw, original[initial]!, "<?>", async ({ doc, editor, runAndWaitForPickStart, replies, emit, patches, currentDraftAt, currentCompleted, rust, undo, acknowledge, pickListenerCount, waitForPickRetirement }) => {
      const pending = original.map((_, index) => index);
      let header: CompiledDslDocument|undefined;
      // Every physical slot is independently first and every possible
      // order is completed through the registered command with actual Rust.
      const sequence = order;
      const cycle = snippet.id === "line-segment" && initial === 1;
      const steps = cycle ? [initial, ...sequence] : sequence;
      for (const [step, ordinal] of steps.entries()) {
        const current = doc.getText();
        const offsets = [...current.matchAll(/<\?>/g)].map(marker => marker.index!);
        const index = pending.indexOf(ordinal);
        const from = offsets[index]!;
        const snapshot = await currentDraftAt(from);
        header ??= snapshot.compiled.unassignedReferenceDraft?.rootStagePhase?.headerCandidate;
        const draft = requireExecutable(snapshot.compiled.unassignedReferenceDraft!.compiled);
        const native = evaluationPayloadToResult(await rust.evaluate(draft.document!.elements,
          buildEvaluationOptions({ compiledDocument: draft, evaluationLimitIndex: undefined })));
        expect(native.errors).toEqual([]);
        if(mixed){
          expect([...native.computedGeometry.values()].find(item=>item.name==="Spare")).toMatchObject({
            kind:"line",start:{x:40,y:sandwich?48:45},end:{x:50,y:sandwich?48:45}
          });
          expect([...native.computedGeometry.values()].find(item=>item.name==="PriorReader")).toMatchObject({kind:"point",x:42,y:45});
          expect([...native.computedGeometry.values()].find(item=>item.name==="AfterSpare")).toMatchObject(
            coupled&&coupled!=="move"?{kind:"line",start:{x:60,y:60},end:{x:65,y:60}}:
            {kind:"line",start:{x:60,y:65},end:{x:70,y:65}});
          if(coupled) expect([...native.computedGeometry.values()].find(item=>item.name==="Late")).toMatchObject(
            coupled==="move"?{kind:"line",start:{x:80,y:85},end:{x:90,y:85}}:
            {kind:"line",start:{x:65,y:coupled==="chain"?65:60},end:{x:65,y:coupled==="chain"?75:70}});
          if(coupled==="chain"||coupled==="reader")expect([...native.computedGeometry.values()].find(item=>item.name==="Extra")).toMatchObject({
            kind:"line",start:{x:100,y:105},end:{x:110,y:105}
          });
        }
        expect([...native.computedGeometry.values()].find(item => item.name === "KeepBefore")).toMatchObject({ kind: "point", x: 99, y: 98 });
        expect([...native.computedGeometry.values()].find(item => item.name === "KeepTail")).toMatchObject({ kind: "point", x: 97, y: 96 });
        Object.assign(editor.selection, { anchor: doc.positionAt(from), active: doc.positionAt(from + 3),
          start: doc.positionAt(from), end: doc.positionAt(from + 3), isEmpty: false });
        editor.selections = [editor.selection];
        await acknowledge();
        const start = async () => {
          const idle = pickListenerCount(), prior = replies().filter(message => message.type === "referencePickStartRequest").length;
          const pick = await runAndWaitForPickStart().then(publication=>{
          const messages = replies().filter(message => message.type === "referencePickStartRequest"); expect(messages.at(-1)).toBe(publication);
          const result = messages.at(-1)?.graphSnapshot?.result;
          if (messages.length <= prior || result?.status !== "started") {
            throw Error(`Missing Pick ${snippet.id} slot ${ordinal}: ` + JSON.stringify(mocks.showErrorMessage.mock.calls));
          }
          return result;
          });
          return {pick,idle};
        };
        if(cycle && step === 2) {
          const canceled = await start();
          const retired = waitForPickRetirement(canceled.idle);
          const patchCount = patches.length;
          await emit(canceled.pick); await emit({...canceled.pick,status:"canceled"}); await retired;
          expect(doc.getText()).toBe(current);
          expect(patches).toHaveLength(patchCount);
        }
        const {pick,idle} = await start();
        const selected = pick.candidateReferences.find(ref => sourceReferenceText(ref, true) === snippet.picks[ordinal]);
        expect(selected, `candidate ${snippet.picks[ordinal]} in ${snippet.id}#${ordinal}`).toBeDefined();
        const retired = waitForPickRetirement(idle);
        await emit(pick); await emit({ ...pick, status: "confirmed", resultKind: "geometry", references: [selected!] });
        await retired;
        const expected = current.slice(0, from) + snippet.picks[ordinal] + current.slice(from + 3);
        expect(doc.getText(), `${snippet.id}#${ordinal} one selected field`).toBe(expected);
        expect(patches.at(-1)).toEqual({ from, to: from + 3, text: snippet.picks[ordinal] });
        if(cycle && step === 0){
          await undo();
          expect(doc.getText()).toBe(current);
          continue;
        }
        pending.splice(index, 1);
        expect([...doc.getText().matchAll(/<\?>/g)]).toHaveLength(pending.length);
        if (pending.length === 0) {
          const completed = await currentCompleted(expected);
          if(snippet.id==="move-later-target"){
            if(!header||!completed.runtimeTransformationRecipes||!completed.typedDependencyGraph)throw Error("Missing stage evidence");
            expect(canonicalRetainedTransformationPlansMatch(header,completed)).toBe(true);
            const oldIds=new Set(header.runtimeTransformationRecipes?.map(recipe=>recipe.id));
            const newRecipe=completed.runtimeTransformationRecipes.find(recipe=>!oldIds.has(recipe.id));
            const graph=completed.typedDependencyGraph;
            const newPlan=graph.transformationPlans.find(plan=>plan.recipeId===newRecipe?.id);
            if(!newPlan)throw Error("Missing inserted recipe plan");
            // An included but invented/omitted predecessor, or a changed
            // existing recipe operation, cannot authorize completion.
            const brokenGraph={...graph,transformationPlans:graph.transformationPlans.map(plan=>({...plan,
              predecessorRecipeIndices:plan.predecessorRecipeIndices.filter(index=>index!==newPlan.recipeIndex)}))};
            expect(canonicalRetainedTransformationPlansMatch(header,{...completed,typedDependencyGraph:brokenGraph})).toBe(false);
            const altered=completed.runtimeTransformationRecipes.map(recipe=>oldIds.has(recipe.id)?{...recipe,enabled:false}:recipe);
            expect(canonicalRetainedTransformationPlansMatch(header,{...completed,runtimeTransformationRecipes:altered})).toBe(false);
          }
          const result = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
            buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
          expect(result.errors, `${snippet.id} complete real Rust`).toEqual([]);
          if(mixed){
            expect([...result.computedGeometry.values()].find(item=>item.name==="Spare")).toMatchObject({
              kind:"line",start:{x:40,y:sandwich?68:snippet.id==="move-prior-target"?65:45},
              end:{x:50,y:sandwich?68:snippet.id==="move-prior-target"?65:45}
            });
            expect([...result.computedGeometry.values()].find(item=>item.name==="PriorReader")).toMatchObject({kind:"point",x:42,y:45});
            expect([...result.computedGeometry.values()].find(item=>item.name==="AfterSpare")).toMatchObject(
              coupled&&coupled!=="move"?{kind:"line",start:{x:60,y:selectsLater?80:60},end:{x:65,y:selectsLater?80:60}}:
              {kind:"line",start:{x:60,y:selectsLater?85:65},end:{x:70,y:selectsLater?85:65}});
            if(coupled)expect([...result.computedGeometry.values()].find(item=>item.name==="Late")).toMatchObject(
              coupled==="move"?{kind:"line",start:{x:80,y:85},end:{x:90,y:85}}:
              {kind:"line",start:{x:65,y:(selectsLater?80:60)+(coupled==="chain"?5:0)},end:{x:65,y:70+(coupled==="chain"?5:0)}});
            if(coupled==="chain"||coupled==="reader")expect([...result.computedGeometry.values()].find(item=>item.name==="Extra")).toMatchObject({
              kind:"line",start:{x:100,y:coupled==="reader"&&selectsLater?87:105},
              end:{x:110,y:coupled==="reader"&&selectsLater?87:105}
            });
            if(coupled==="reader")expect([...result.computedGeometry.values()].find(item=>item.name==="LaterReader")).toMatchObject({
              kind:"point",x:65,y:selectsLater?79:61
            });
          }
          expect([...result.computedGeometry.values()].find(item => item.name === "KeepBefore")).toMatchObject({ kind: "point", x: 99, y: 98 });
          expect([...result.computedGeometry.values()].find(item => item.name === "KeepTail")).toMatchObject({ kind: "point", x: 97, y: 96 });
        }
      }
      for (const _ of sequence) { void _; await undo(); }
      expect(doc.getText()).toBe(raw);
    });
  }, 30000);
});

const identityScenario = (occupied:boolean, repeated:boolean) => ["nui 1",'import "./lib.nui" as lib',"module Shape(base:point) {",
  "point A = offset(from:base,dx:-7.123456789321,dy:13.987654321987)",
  "point B = offset(from:A,dx:0,dy:-9.271828182845)",
  "curve Round=bezier(start:A,end:A,startAngle:180,startLength:3.1,endAngle:.startAngle,endLength:.startLength,intermediates:[knot(point:B,angle:0,incoming:.startLength+1,outgoing:.incoming)])",
  "namespace G {","point Tip=between(start:A,end:B,ratio:0.6)","line First=polar(start:Tip,angle:160,length:10)","line Second=polar(start:Tip,angle:- First#input#angle,length:10)",
  "point Cross=intersection(line1:"+(occupied?"Second":"<?>")+",line2:"+(occupied?"First":"<?>")+",index:0)",
  "}","}","example {","point Base=coordinate(x:0,y:0)","instance Demo=Shape(base:Base)",...(repeated?["point Other=coordinate(x:73,y:24)","instance OtherDemo=Shape(base:Other)"]:[]),"instance Neighbor=lib::Mark()","}"].join("\n");
const knotIdentities=(compiled:CompiledDslDocument)=>{
  const execution=compiled.unassignedReferenceDraft?.compiled??compiled;
  return execution.document?.elements.flatMap(element=>element.type==="bezierCurve"?
    [[element.id,element.intermediatePoints.map(knot=>knot.id)]]:[]);
};
describe("#2954 unrelated Bézier knot identity survives Pick and Undo",()=>{
  it.each([{occupied:false,repeated:false,slot:1},{occupied:false,repeated:false,slot:2},{occupied:true,repeated:false,slot:2},{occupied:false,repeated:true,slot:1},{occupied:true,repeated:true,slot:2}])("fills or re-picks field $occupied repeated $repeated slot $slot",async ({occupied,repeated,slot})=>{
    const text=identityScenario(occupied,repeated), value=occupied?"First":"<?>", target=slot===2?"line2:":"line1:", offset=text.indexOf(target,text.indexOf("point Cross"))+target.length;
    await setupNative(text,offset,value,async({doc,runAndWaitForPickStart,replies,emit,pickListenerCount,waitForPickRetirement,patches,acknowledge,undo,currentDraftAt,currentCompleted})=>{
      const before=occupied?await currentCompleted(text):(await currentDraftAt(offset)).compiled;
      const beforeKnots=knotIdentities(before);
      expect(beforeKnots).toHaveLength(repeated?2:1);
      await acknowledge(); const idle=pickListenerCount();
      const pick=await runAndWaitForPickStart().then(publication=>{
        expect(replies().filter(m=>m.type==="referencePickStartRequest").at(-1)).toBe(publication); const result=publication.graphSnapshot?.result;
        if(result?.status!=="started") throw Error(JSON.stringify(mocks.showErrorMessage.mock.calls));return result;
      });
      const chosen=occupied?"Round":slot===2?"Second":"First";
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===chosen);
      expect(selected).toBeDefined();const retired=waitForPickRetirement(idle);
      await emit(pick); await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      expect(patches).toEqual([{from:offset,to:offset+value.length,text:chosen}]);
      const expected=text.slice(0,offset)+chosen+text.slice(offset+value.length);
      expect(doc.getText()).toBe(expected);
      const after=occupied?await currentCompleted(expected):(await currentDraftAt(expected.indexOf("<?>"))).compiled;
      expect(knotIdentities(after)).toEqual(beforeKnots);
      await undo(); expect(doc.getText()).toBe(text);
      const restored=occupied?await currentCompleted(text):(await currentDraftAt(offset)).compiled;
      expect(knotIdentities(restored)).toEqual(beforeKnots);
    });
  },30000);
});

describe("#2954 root drawing without a Module instance",()=>{
  it.each([false,true])("keeps independent knot IDs for an ordinary root with an unused import, occupied=%s",async occupied=>{
    const text=["nui 1",'import "./lib.nui" as lib',
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
      "curve Round=bezier(start:A,end:B,startAngle:10,startLength:3,endAngle:30,endLength:4,intermediates:[knot(point:(5,2),angle:30,incoming:.startLength+1,outgoing:.incoming)])",
      "line Rail=segment(start:(0,0),end:(10,0))","line Alt=segment(start:(0,1),end:(10,1))",
      "line Cross=segment(start:(5,-10),end:(5,10))",
      "point Mark=intersection(line1:"+(occupied?"Rail":"<?>")+",line2:Cross,index:0)"
    ].join("\n");
    const value=occupied?"Rail":"<?>", offset=text.indexOf("line1:",text.indexOf("point Mark"))+"line1:".length;
    await setupNative(text,offset,value,async({doc,runAndWaitForPickStart,replies,emit,pickListenerCount,waitForPickRetirement,patches,acknowledge,undo,currentDraftAt,currentCompleted})=>{
      const before=occupied?await currentCompleted(text):(await currentDraftAt(offset)).compiled;
      const ids=knotIdentities(before);
      expect(ids).toHaveLength(1);
      await acknowledge();const idle=pickListenerCount();
      const pick=await runAndWaitForPickStart().then(publication=>{
        expect(replies().filter(message=>message.type==="referencePickStartRequest").at(-1)).toBe(publication); const result=publication.graphSnapshot?.result;
        if(result?.status!=="started")throw Error(JSON.stringify(mocks.showErrorMessage.mock.calls));
        return result;
      });
      const reference=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Alt");
      expect(reference).toBeDefined();const retired=waitForPickRetirement(idle);
      await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[reference!]});await retired;
      const expected=text.slice(0,offset)+"Alt"+text.slice(offset+value.length);
      expect(patches).toEqual([{from:offset,to:offset+value.length,text:"Alt"}]);
      expect(doc.getText()).toBe(expected);
      expect(knotIdentities(await currentCompleted(expected))).toEqual(ids);
      await undo();expect(doc.getText()).toBe(text);
      expect(knotIdentities(occupied?await currentCompleted(text):(await currentDraftAt(offset)).compiled)).toEqual(ids);
    });
  },30000);
});
