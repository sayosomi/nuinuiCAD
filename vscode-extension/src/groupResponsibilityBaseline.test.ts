import { writeFile } from "node:fs/promises";
import * as vscode from "vscode";
import { mocks,emitDocumentChange,commandHandlerFor } from "./extensionTestFixture";
import { afterAll, describe, expect, inject, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { buildOutputPlan } from "../../src/output/outputCore";
import { projectCanvasLayerPresentation } from "../../src/model/canvasLayerPresentation";
import { effectiveCanvasVisibleElementIds } from "../../src/geometry/canvasDrawingBounds";
import { queryRuntimeDeclarationFacts } from "@nuinuicad/nui-language/workspace";
import { runtimeTemplateIdsByGeneratedId } from "../../src/model/runtimeOccurrence";
import { selectGeometrySetTemplates, selectGeometrySetOccurrences, queryDslCanvasSourceDefinitionQualified } from "@nuinuicad/nui-language";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { parsePdf } from "../../test/pdfArtifactInspector";

const root = readFileSync("test/fixtures/group-responsibility-baseline/current-root.nui", "utf8");
const library = readFileSync("test/fixtures/group-responsibility-baseline/current-lib.nui", "utf8");
const position = root.indexOf("start: P") + "start: ".length;
const expected = [
  { name: "RootLine", x: 51, y: 52, depth: 0 },
  { name: "One", x: 1, y: 2, depth: 1 },
  { name: "Two", x: 2, y: 4, depth: 2 },
  { name: "Three", x: 3, y: 6, depth: 3 },
  { name: "Four", x: 4, y: 8, depth: 4 },
  { name: "Edge", x: 5, y: 12, depth: 2 },
  { name: "Edge", x: 5, y: 14, depth: 2 }
];

describe("#2963 preserved behavior through the public namespace and collection cutover", () => {
  it("matches a hand-authored declaration and coordinate oracle through registered Host, real Rust, Canvas and formal outputs", async () => {
    await setupNative(root, position, "P", async ({ currentCompleted, rust, run, replies, emit, pickListenerCount, waitForPickRetirement, patches, doc, savedPath }) => {
      const compiled = await currentCompleted(root);
      expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
      const elements = compiled.document.elements;
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
      const ts = evaluateElementsReference(elements, options);
      const actual = evaluationPayloadToResult(await rust.evaluate(elements, options));
      for (const evaluation of [ts, actual]) {
        expect(evaluation.errors).toEqual([]);
        const lines = [...evaluation.computedGeometry.values()].filter(geometry => geometry.kind === "line" && geometry.name !== "Hidden");
        expect(lines).toHaveLength(expected.length);
        for (const item of expected) {
          const geometry = lines.find(line => line.name === item.name && line.kind === "line" && line.start.y === item.y);
          expect(geometry).toMatchObject({
            kind: "line", start: { x: item.x, y: item.y }, end: { x: item.x + 10, y: item.y }
          });
        }
        const hidden = elements.find(element => element.name === "Hidden")!;
        const disabled = elements.find(element => element.name === "Disabled")!;
        expect(evaluation.computedGeometry.has(hidden.id)).toBe(true);
        expect(evaluation.effectiveVisibleElementIds?.has(hidden.id)).toBe(true);
        expect(evaluation.computedGeometry.has(disabled.id)).toBe(false);
        expect(evaluation.effectiveEnabledElementIds?.has(disabled.id)).toBe(false);
      }
      for (const item of expected.filter(item => item.name !== "Edge")) {
        const element = elements.find(element => element.name === item.name)!;
        const result = queryRuntimeDeclarationFacts(compiled, element.id);
        expect(result.status).toBe("ready");
        if (result.status !== "ready") throw Error("Missing declaration facts");
        expect(result.facts.lexicalScopes.filter(scope => scope.kind === "namespace")).toHaveLength(item.depth);
        expect(result.facts.owner.range.from).toEqual(root.indexOf(item.name + " ="));
        expect(queryDslCanvasSourceDefinitionQualified({
          source: compiled.moduleRuntimeContext!.graph.rootSource, compiled, runtimeElementId: element.id
        })).toEqual({
          source: result.facts.owner.source, sourceStatementIndex: result.facts.owner.statementIndex,
          range: { from: root.indexOf(item.name + " ="), to: root.indexOf(item.name + " =") + item.name.length }
        });
      }
      const edgeElements = elements.filter(element => element.name === "Edge");
      expect(edgeElements).toHaveLength(2);
      const edgeFacts = edgeElements.map(element => queryRuntimeDeclarationFacts(compiled, element.id));
      expect(edgeFacts.every(result => result.status === "ready")).toBe(true);
      if (edgeFacts[0]?.status !== "ready" || edgeFacts[1]?.status !== "ready") throw Error("Missing saved ownership");
      expect(edgeFacts[0].facts.owner.statement).toEqual(edgeFacts[1].facts.owner.statement);
      expect(edgeFacts[0].facts.owner.source.kind).toBe("dependency-saved");
      expect(edgeFacts[0].facts.owner.range.from).toBe(library.indexOf("Edge ="));
      expect(edgeFacts[0].facts.lexicalScopes.map(scope => scope.kind)).toEqual(["namespace", "namespace", "module", "root"]);
      expect(edgeElements[0]!.id).not.toEqual(edgeElements[1]!.id);
      expect(elements.some(element=>element.name==="Pattern")).toBe(false);
      const set = compiled.sourceLexicalNamespace!.allDeclarations.find(decl=>decl.name==="PatternGeometry")!;
      const members=selectGeometrySetOccurrences(selectGeometrySetTemplates(compiled,{groupStatementId:set.statementId,instancePath:[]}),actual);
      expect(members.status).toBe("ready");
      if(members.status!=="ready")throw Error("missing selection");
      expect(members.members.map(member=>member.elementId)).not.toContain(elements.find(e=>e.name==="RootLine")?.id);
      const initialLayer = projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation:actual});
      const hiddenLayer=initialLayer.layers.find(item=>item.name==="HiddenDraft")!;
      const layer = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: actual,hiddenLayerIds:new Set([hiddenLayer.id]) });
      const visible = effectiveCanvasVisibleElementIds({ elements, evaluation: actual, canvasLayerPresentation: layer });
      expect(elements.filter(element => element.type === "line" && actual.computedGeometry.has(element.id) && visible.has(element.id)).map(element => element.name))
        .toEqual(expected.map(item => item.name));
      const drafting = layer.layers.find(item => item.name === "drafting")!;
      const off = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: actual, hiddenLayerIds: new Set([drafting.id,hiddenLayer.id]) });
      expect(elements.filter(element => element.type === "line" && actual.computedGeometry.has(element.id) && effectiveCanvasVisibleElementIds({
        elements, evaluation: actual, canvasLayerPresentation: off
      }).has(element.id)).map(element => element.name)).toEqual(["RootLine"]);

      const expectedPlaced = expected.slice(1).map(item => ({
        kind: "line", name: item.name, start: { x: item.x + 19, y: item.y + 28 },
        end: { x: item.x + 29, y: item.y + 28 }
      }));
      const svg = buildOutputPlan({ compiledDocument: compiled, output: compiled.document.svgOutputs[0]!, evaluation: actual });
      const pdf = buildOutputPlan({ compiledDocument: compiled, output: compiled.document.printOutputs[0]!, evaluation: actual });
      for (const evaluation of [ts, actual]) {
        for (const output of [...compiled.document.svgOutputs, ...compiled.document.printOutputs]) {
          const plan = buildOutputPlan({ compiledDocument: compiled, output, evaluation });
          expect(plan.drawables).toHaveLength(expectedPlaced.length);
          expect(plan.drawables).toMatchObject(expectedPlaced);
          expect(plan.drawables.map(item => item.kind === "text" ? null : item.stroke.colorHex)).toEqual(Array(6).fill("#123456"));
        }
      }
      const process = new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as string);
      try {
        const svgPath = join(savedPath, "..", "baseline.svg");
        const pdfPath = join(savedPath, "..", "baseline.pdf");
        expect(await process.exportOutput({ path: svgPath, payload: svg.rustPayload })).toEqual({ exported: true });
        expect(await process.exportOutput({ path: pdfPath, payload: pdf.rustPayload })).toEqual({ exported: true });
        const paths = [...new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml").querySelectorAll("path")];
        expect(paths).toHaveLength(6);
        const round = (value: number) => Math.round(value * 1000) / 1000;
        const marginAndHalfStroke = 1 + 25.4 / 96;
        for (const [index, path] of paths.entries()) {
          const placed = expectedPlaced[index]!;
          const coords = path.getAttribute("d")!.match(/[-+]?(?:\d*\.\d+|\d+)/g)!.map(Number);
          expect(coords).toEqual([
            round(placed.start.x - 20 + marginAndHalfStroke), round(42 - placed.start.y + marginAndHalfStroke),
            round(placed.end.x - 20 + marginAndHalfStroke), round(42 - placed.end.y + marginAndHalfStroke)
          ]);
          expect(path.getAttribute("stroke")).toBe("#123456");
        }
        const pages = parsePdf(readFileSync(pdfPath)).pages;
        expect(pages).toHaveLength(1);
        const geometry = pages[0]!.ops.filter(op => ["m", "l", "S"].includes(op.op));
        expect(geometry.map(op => op.op)).toEqual(Array.from({ length: 6 }, () => ["m", "l", "S"]).flat());
        expect(pdf.print?.pages[0]?.origin).toEqual({ x: 0, y: 0 });
        for (let index = 0; index < 6; index++) {
          const start = geometry[index * 3]!.args as number[];
          const end = geometry[index * 3 + 1]!.args as number[];
          const placed = expectedPlaced[index]!;
          // The native PDF writer serializes points to 3 decimal places.
          expect(start).toEqual([round(placed.start.x * 72 / 25.4), round(placed.start.y * 72 / 25.4)]);
          expect(end).toEqual([round(placed.end.x * 72 / 25.4), round(placed.end.y * 72 / 25.4)]);
        }
      } finally { process.dispose(); }
      // A registered existing operation at a supported ordinary root slot.
      const idle = pickListenerCount();
      await run();
      const pick = await vi.waitFor(() => {
        const result = replies().findLast(message => message.type === "referencePickStartRequest")?.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Missing registered Pick");
        return result;
      });
      expect(pick.candidateReferences.some(reference => sourceReferenceText(reference, true) === "P")).toBe(true);
      const retired = waitForPickRetirement(idle);
      await emit(pick);
      await emit({ ...pick, status: "canceled" });
      await retired;
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(root);
    }, undefined, undefined, library);
  }, 30000);
  it("keeps if/for execution and generated template membership separate from declaration facts", async () => {
    const source = [
      "nui 1", "layer Draft", "point Root = coordinate(x: 0, y: 0)",
      "namespace Outer {", " namespace Inner {",
      "  if (true) {", "   for i in range(min: 1, max: 2, step: 1) {",
      "    point P = coordinate(x: i, y: 10 * i)", "   }",
      "  } else {", "   point Inactive = coordinate(x: 99, y: 99)", "  }", " }", "}", "group OuterGeometry=Outer::*", "apply OuterGeometry(layer:Draft)"
    ].join("\n");
    await setupNative(source, source.indexOf("Root"), "Root", async ({ currentCompleted, rust }) => {
      const compiled = await currentCompleted(source);
      const elements = compiled.document.elements;
      const template = elements.find(element => element.name === "P")!;
      const inactive = elements.find(element => element.name === "Inactive")!;
      expect(elements.some(element=>element.name==="Outer")).toBe(false);
      const set=compiled.sourceLexicalNamespace!.allDeclarations.find(decl=>decl.name==="OuterGeometry")!;
      const selection=selectGeometrySetTemplates(compiled,{groupStatementId:set.statementId,instancePath:[]});
      expect(selection.status).toBe("ready");
      if(selection.status!=="ready")throw Error("missing templates");
      expect(selection.members.map(member=>member.templateElementId)).toContain(template.id);
      expect(selection.members.map(member=>member.templateElementId)).toContain(inactive.id);
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
      const ts = evaluateElementsReference(elements, options);
      const native = evaluationPayloadToResult(await rust.evaluate(elements, options));
      for (const result of [ts, native]) {
        expect(result.errors).toEqual([]);
        const rows = result.forGroupGeneratedRows!.filter(row => row.templateElementId === template.id);
        expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual([[0], [1]]);
        expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toMatchObject([
          { kind: "point", x: 1, y: 10 }, { kind: "point", x: 2, y: 20 }
        ]);
        expect(result.computedGeometry.has(inactive.id)).toBe(false);
        const templates = runtimeTemplateIdsByGeneratedId(result.forGroupGeneratedRows);
        expect(rows.map(row => templates.get(row.generatedElementId))).toEqual([template.id, template.id]);
        expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(2);
        const layer = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: result });
        const draft = layer.layers.find(item => item.name === "Draft")!;
        const off = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: result, hiddenLayerIds: new Set([draft.id]) });
        const visible = effectiveCanvasVisibleElementIds({ elements, evaluation: result, canvasLayerPresentation: off });
        expect(rows.every(row => !visible.has(row.generatedElementId))).toBe(true);
      }
    });
  }, 30000);
});

it.each([1,5])("#2968 registered F12, Shift+F12 and F2 retain internal source interpretation across a saved graph at depth %i",async depth=>{
  const names=Array.from({length:depth},(_,i)=>"N"+i),path=names.join("::")+"::";
  const source=[
    "nui 1",'import "./lib.nui" as lib',"point P=coordinate(x:99,y:0)",
    ...names.map(name=>"namespace "+name+" {"),
    "point P=coordinate(x:1,y:2)","line Edge=segment(start:P,end:(10,2))",
    ...names.map(()=>"}"),"group Selected=["+path+"Edge]",
    "line Reader=segment(start: "+path+"Edge#end,end:(20,3))",
    "instance First=lib::M(dx:5)","instance Second=lib::M(dx:17)",
    "line Public=segment(start:First.Out#end,end:Second.Out#end)"
  ].join("\r\n");
  const saved=[
    "nui 1","export module M(dx:number) {","namespace Geometry {",
    "line Edge=segment(start:(dx,8),end:(dx+10,8))","}","export { Out:Geometry::Edge }","}"
  ].join("\n");
  const declaration=source.indexOf("line Edge")+5, member=source.indexOf(path+"Edge]",source.indexOf("group Selected"))+path.length,
    reader=source.lastIndexOf(path+"Edge#end")+path.length;
  await setupNative(source,reader,"Edge",async({doc,editor,currentCompleted,rust,undo,savedPath})=>{
    // Native getText(range) is required by the exact Source command fence.
    // The general test document omits it; give this registered editor the
    // real VS Code range behavior while retaining its owned Source snapshot.
    const readText=doc.getText.bind(doc);
    doc.getText=(range?:{start:vscode.Position;end:vscode.Position})=>{
      const text=readText();
      return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;
    };
    const compiled=await currentCompleted(source);
    expect(compiled.namespaceTransition).toBe(true);
    expect(compiled.moduleRuntimeContext?.graph.nodes.size).toBe(2);
    const at=(offset:number)=>doc.positionAt(offset) as unknown as vscode.Position;
    const native=doc as unknown as vscode.TextDocument, token=undefined as unknown as vscode.CancellationToken;
    const definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider;
    const references=mocks.referenceRegistrations[0]!.provider as vscode.ReferenceProvider;
    const renames=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    for(const use of [member,reader]){
      const links=await definitions.provideDefinition(native,at(use+1),token) as vscode.DefinitionLink[];
      expect(links?.[0]?.targetSelectionRange).toEqual({start:at(declaration),end:at(declaration+4)});
    }
    const publicMember=source.indexOf("First.Out")+6;
    const publicLinks=await definitions.provideDefinition(native,at(publicMember+1),token) as vscode.DefinitionLink[];
    expect(publicLinks?.[0]?.targetUri.fsPath).toBe(savedPath);
    expect(publicLinks?.[0]?.targetSelectionRange).toEqual({start:{line:5,character:9},end:{line:5,character:12}});
    const found=await references.provideReferences(native,at(reader+1),{includeDeclaration:true},token);
    expect(found?.map(row=>row.range.start)).toEqual([declaration,member,reader].map(at));
    const edit=await renames.provideRenameEdits(native,at(reader+1),"Seam",token) as unknown as {
      replacements:Array<{uri:unknown;range:{start:vscode.Position;end:vscode.Position};replacement:string}>
    };
    expect(edit?.replacements.map(row=>[row.range.start,row.range.end,row.replacement]))
      .toEqual([declaration,member,reader].map(from=>[at(from),at(from+4),"Seam"]));
    const runtime=async(current:typeof compiled)=>{
      const options=buildEvaluationOptions({compiledDocument:current,evaluationLimitIndex:current.document.evaluationLimitIndex});
      const result=evaluationPayloadToResult(await rust.evaluate(current.document.elements,options));
      expect(result.errors).toEqual([]);
      return [...result.computedGeometry.values()].filter(row=>row.kind==="line")
        .map(row=>row.kind==="line"?[{x:row.start.x,y:row.start.y},{x:row.end.x,y:row.end.y}]:null);
    };
    const before=await runtime(compiled);
    expect(before).toEqual([
      [{x:1,y:2},{x:10,y:2}],[{x:10,y:2},{x:20,y:3}],
      [{x:5,y:8},{x:15,y:8}],[{x:17,y:8},{x:27,y:8}],[{x:15,y:8},{x:27,y:8}]
    ]);
    let next=source;
    for(const from of [declaration,member,reader].sort((a,b)=>b-a))next=next.slice(0,from)+"Seam"+next.slice(from+4);
    doc.setSourceText(next);doc.version++;emitDocumentChange(doc);
    const after=await currentCompleted(next);
    expect(await runtime(after)).toEqual(before);
    expect(doc.getText()).toBe(next);
    doc.setSourceText(source);doc.version++;emitDocumentChange(doc,1);
    expect(await runtime(await currentCompleted(source))).toEqual(before);
    mocks.activeTextEditor=editor;
    mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    const position=doc.positionAt(reader+1);
    Object.assign(editor.selection,{anchor:position,active:position,start:position,end:position,isEmpty:true});
    editor.selections=[editor.selection];
    await commandHandlerFor("nuinuiCAD.expandReference")!();
    const from=reader-path.length;
    const expanded=source.slice(0,from)+"::"+source.slice(from);
    expect(doc.getText()).toBe(expanded);
    expect(await runtime(await currentCompleted(expanded))).toEqual(before);
    const expandedPosition=doc.positionAt(reader+3);
    Object.assign(editor.selection,{anchor:expandedPosition,active:expandedPosition,start:expandedPosition,end:expandedPosition,isEmpty:true});
    await commandHandlerFor("nuinuiCAD.shortenReference")!();
    expect(doc.getText()).toBe(source);
    expect(await runtime(await currentCompleted(source))).toEqual(before);
    await undo();
    expect(doc.getText()).toBe(expanded);
    expect(await runtime(await currentCompleted(expanded))).toEqual(before);
    await undo();
    expect(doc.getText()).toBe(source);
    expect(await runtime(await currentCompleted(source))).toEqual(before);
    // Real saved dependency changes without a watcher notification invalidate
    // the registered graph proof: no further edit may be applied.
    await writeFile(savedPath,saved.replace("dx+10","dx+11"));
    Object.assign(editor.selection,{anchor:position,active:position,start:position,end:position,isEmpty:true});
    const writes=editor.edit.mock.calls.length;
    await commandHandlerFor("nuinuiCAD.expandReference")!();
    expect(editor.edit.mock.calls.length).toBe(writes);
    expect(doc.getText()).toBe(source);
  },undefined,undefined,saved,undefined,{namespaceTransition:true});
});

it.each([ {depth:0,dynamic:false},{depth:1,dynamic:false},{depth:5,dynamic:false},{depth:5,dynamic:true} ])(
  "#2968 registered Step Value uses the exact static Module owner at $depth namespace levels (dynamic=$dynamic)",
  async ({depth,dynamic})=>{
    const saved="nui 1\nexport module Fixture() {\n line Rail=segment(start:(0,0),end:(20,0))\n export { Out:Rail }\n}";
    const source=[
      "nui 1",'import "./lib.nui" as lib',"module Panel() {","instance In=lib::Fixture()",
      ...(dynamic?["if(true) {"]:[]),...Array.from({length:depth},(_,i)=>"namespace N"+i+" {"),
      "line Target=offset(sources:[In.Out],distance:3,side:@left)",
      ...Array.from({length:depth},()=>"}"),...(dynamic?["}"]:[]),"}",
      "module Other() {","line Rail=segment(start:(99,0),end:(119,0))","line Target=offset(sources:[Rail],distance:4,side:@right)","}",
      "example {","instance PanelDemo=Panel()","instance OtherDemo=Other()","}"
    ].join("\n");
    const start=source.indexOf("@left");
    await setupNative(source,start,"@left",async({doc,editor,rust,currentCompleted,patches,undo})=>{
      const readText=doc.getText.bind(doc);
      doc.getText=(range?:{start:vscode.Position;end:vscode.Position})=>{
        const text=readText();return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;
      };
      const observe=async(text:string)=>{
        const compiled=await currentCompleted(text);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})));
        expect(evaluation.errors).toEqual([]);
        return [...evaluation.computedGeometry.values()].filter(row=>row.kind==="offsetLine"&&row.name==="Target")
          .map(row=>row.kind==="offsetLine"?[row.start?.x,row.start?.y]:null);
      };
      const before=await observe(source);
      expect(before).toEqual([[0,3],[99,-4]]);
      mocks.activeTextEditor=editor;
      mocks.activeTabInput=new mocks.TabInputText(doc.uri);
      await commandHandlerFor("nuinuiCAD.stepSourceValueForward")!();
      if(dynamic){
        expect(doc.getText()).toBe(source);expect(patches).toEqual([]);
      }else{
        const next=source.slice(0,start)+"@right"+source.slice(start+5);
        expect(doc.getText()).toBe(next);
        expect(patches).toEqual([{from:start,to:start+5,text:"@right"}]);
        expect(await observe(next)).toEqual([[0,-3],[99,-4]]);
        await undo();
        expect(doc.getText()).toBe(source);expect(await observe(source)).toEqual(before);
      }
    },undefined,undefined,saved,undefined,{namespaceTransition:true});
  }
);

it("#2968 registered symbolic point conversion preserves a deep namespace, selected set, and saved graph",async()=>{
  const names=Array.from({length:5},(_,i)=>"N"+i),path=names.join("::")+"::";
  const source=["nui 1",'import "./lib.nui" as lib',"instance Saved=lib::Mark()","point Base=coordinate(x:10,y:20)",
    ...names.map(name=>"namespace "+name+" {"),"point Target=coordinate(x: ::Base#x + 3,y: ::Base#y + 4)",
    "point Reader=offset(from: Target,dx:1,dy:0)",...names.map(()=>"}"),"group Selected=["+path+"Target]"].join("\n");
  const position=source.indexOf("point Target")+6;
  await setupNative(source,position,"Target",async({doc,editor,currentCompleted,rust})=>{
    const read=doc.getText.bind(doc);
    doc.getText=(range?:{start:vscode.Position;end:vscode.Position})=>{
      const text=read();return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;
    };
    const history:string[]=[];
    editor.edit.mockImplementation(async(callback,options)=>{
      expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
      const edits:Array<{from:number;to:number;replacement:string}>=[];
      callback({replace:(range:vscode.Range,replacement:string)=>edits.push({from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),replacement})});
      expect(edits.length).toBeGreaterThan(0);
      const old=doc.getText();history.push(old);
      const next=edits.sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.replacement+text.slice(edit.to),old);
      doc.setSourceText(next);doc.version++;emitDocumentChange(doc);return true;
    });
    const observe=async(text:string)=>{
      const compiled=await currentCompleted(text);
      const evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})));
      expect(evaluated.errors).toEqual([]);
      return [...evaluated.computedGeometry.values()].filter(row=>row.kind==="point").map(row=>row.kind==="point"?[row.name,row.x,row.y]:null);
    };
    const before=await observe(source);
    expect(before).toContainEqual(["Target",13,24]);expect(before).toContainEqual(["Reader",14,24]);
    mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    await commandHandlerFor("nuinuiCAD.convertPointToXYOffset")!();
    const changed=doc.getText();
    expect(changed).toContain("point Target=offset(from: ::Base, dx: 3,dy: 4)");
    expect(changed).toContain("group Selected=["+path+"Target]");
    expect(history).toEqual([source]);
    expect(await observe(changed)).toEqual(before);
    const at=doc.positionAt(position);
    Object.assign(editor.selection,{anchor:at,active:at,start:at,end:at,isEmpty:true});
    await commandHandlerFor("nuinuiCAD.convertPointToCoordinate")!();
    expect(doc.getText()).toContain("point Target=coordinate(");
    expect(history).toHaveLength(2);
    expect(await observe(doc.getText())).toEqual(before);
    doc.setSourceText(history.pop()!);doc.version++;emitDocumentChange(doc,1);
    expect(doc.getText()).toBe(changed);expect(await observe(changed)).toEqual(before);
    doc.setSourceText(history.pop()!);doc.version++;emitDocumentChange(doc,1);
    expect(doc.getText()).toBe(source);expect(await observe(source)).toEqual(before);
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it("#2968 registered completion and calculation display preserve a five-level namespace", async()=>{
  const names=Array.from({length:5},(_,i)=>"N"+i),path=names.join("::")+"::";
  const source=["nui 1",...names.map(name=>"namespace "+name+" {"),"point P=coordinate(x:3,y:4)",
    "const Total:number=12+3",...names.map(()=>"}"),"point Use=offset(from: "+path+"P,dx:0,dy:0)"].join("\n");
  const at=source.indexOf("const Total")+6;
  await setupNative(source,at,"Total",async({doc,editor,currentCompleted})=>{
    const compiled=await currentCompleted(source);
    expect(compiled.diagnostics).toEqual([]);
    const native=doc as unknown as vscode.TextDocument;
    const token={isCancellationRequested:false} as vscode.CancellationToken;
    const provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
    const completion=await provider.provideCompletionItems(native,doc.positionAt(source.lastIndexOf(path)+"N0::".length) as vscode.Position,token,{triggerKind:0,triggerCharacter:undefined});
    const items=Array.isArray(completion)?completion:completion?.items;
    const candidate=items?.find(item=>item.label==="N1::N2::N3::N4::P");
    expect(candidate).toBeDefined();
    const signature=mocks.signatureHelpRegistrations[0]!.provider as vscode.SignatureHelpProvider;
    const help=await signature.provideSignatureHelp(native,doc.positionAt(source.indexOf("coordinate(x:")+13) as vscode.Position,token,undefined as never);
    expect(help?.signatures[0]?.label).toContain("coordinate");
    expect(help?.activeParameter).toBe(0);
    const pickers:Array<{items:readonly vscode.QuickPickItem[]}>=[];
    const dispose=()=>({dispose:()=>undefined});
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],show:()=>undefined,hide:()=>undefined,dispose:()=>undefined,
        onDidAccept:dispose,onDidHide:dispose};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    const caret=doc.positionAt(at);
    Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];
    await commandHandlerFor("nuinuiCAD.showEvaluationResult")!();
    expect(pickers[0]?.items[0]).toMatchObject({label:"15",description:"= 12+3"});
    expect(editor.edit).not.toHaveBeenCalled();
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it.each([0,1,5].flatMap(depth=>[false,true].map(marker=>({depth,marker}))))(
  "#2968 registered occupied/draft construction Pick at namespace depth $depth (marker=$marker)",async({depth,marker})=>{
    const names=Array.from({length:depth},(_,i)=>"N"+i);
    const raw=["nui 1",'import "./lib.nui" as lib',"module Part(dx:number) {",
      ...names.map(name=>"namespace "+name+" {"),"point A=coordinate(x:dx,y:0)","point B=coordinate(x:dx+10,y:0)",
      "point D=coordinate(x:dx+30,y:10)","line Work=segment(start:A,end: "+(marker?"<?>":"B")+")",
      "point Reader=from(source:Work#end)",...names.map(()=>"}"),"}","example {","instance First=Part(dx:0)",
      "instance Second=Part(dx:80)","instance Saved=lib::Mark()","}"].join("\n");
    const value=marker?"<?>":"B",from=raw.indexOf("end: ")+5;
    await setupNative(raw,from,value,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
      if(marker)expect((await currentDraftAt(from)).compiled.unassignedReferenceDraft).toBeDefined();
      else expect((await currentCompleted(raw)).diagnostics).toEqual([]);
      const idle=pickListenerCount();
      const started=await runAndWaitForPickStart(),pick=started.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Missing exact Pick start");
      const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="D");
      expect(ref).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
      const expected=raw.slice(0,from)+"D"+raw.slice(from+value.length);
      expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+value.length,text:"D"}]);
      const completed=await currentCompleted(expected);
      const ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);
      expect([...ev.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="point"?[[row.x,row.y]]:[])).toEqual([[30,10],[110,10]]);
      await undo();expect(doc.getText()).toBe(raw);
    },undefined,undefined,undefined,undefined,{namespaceTransition:true});
  });

it.each([false,true].flatMap(example=>[false,true].map(marker=>({example,marker}))))(
  "#2968 registered cross-namespace Pick (Example=$example, marker=$marker)",async({example,marker})=>{
    const names=Array.from({length:5},(_,i)=>"N"+i),path=names.join("::")+"::";
    const value=marker?"<?>":"B";
    const raw=["nui 1",'import "./lib.nui" as lib',"instance Saved=lib::Mark()",
      ...(example?["example {"]:[]),"point B=coordinate(x:1,y:2)",...names.map(name=>"namespace "+name+" {"),
      "point D=coordinate(x:30,y:10)",...names.map(()=>"}"),"line Work=segment(start: B,end: "+value+")",
      ...(example?["}"]:[])].join("\n");
    const from=raw.indexOf("end: ")+5;
    await setupNative(raw,from,value,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
      if(marker)expect((await currentDraftAt(from)).compiled.unassignedReferenceDraft).toBeDefined();
      else expect((await currentCompleted(raw)).diagnostics).toEqual([]);
      const idle=pickListenerCount();
      const started=await runAndWaitForPickStart(),pick=started.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Missing exact Pick start");
      const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)===path+"D");
      expect(ref).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
      const expected=raw.slice(0,from)+path+"D"+raw.slice(from+value.length);
      expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+value.length,text:path+"D"}]);
      const completed=await currentCompleted(expected);
      const ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);
      expect([...ev.computedGeometry.values()].flatMap(row=>row.name==="Work"&&row.kind==="line"?[[row.end.x,row.end.y]]:[])).toEqual([[30,10]]);
      await undo();expect(doc.getText()).toBe(raw);
    },undefined,undefined,undefined,undefined,{namespaceTransition:true});
  });

it.each(["file","example","module"] as const)(
  "#2968 registered deep pathDistance parameter Pick ($scope)",async scope=>{
    const names=Array.from({length:5},(_,i)=>"N"+i);
    const raw=["nui 1",'import "./lib.nui" as lib',...(scope==="module"?["module Shape(W:number) {"]:scope==="example"?["example {"]:[]),
      ...names.map(name=>"namespace "+name+" {"),"point A=coordinate(x:0,y:0)", "point B=coordinate(x:"+(scope==="module"?"W":"12")+",y:0)",
      "point C=coordinate(x:"+(scope==="module"?"W":"12")+",y:5)","line AB=segment(start:A,end:B)","line BC=segment(start:B,end:C)",
      "line Rail=join(paths:[AB,BC],closed:false)","point Reader=coordinate(x:pathDistance(path:Rail,point1:Rail#start,point2:<?>)+3,y:1)",
      ...names.map(()=>"}"),...(scope==="module"?["}","example {","instance One=Shape(W:12)","instance Two=Shape(W:35)"]:[]),
      "instance Saved=lib::Mark()",...(scope!=="file"?["}"]:[])].join("\n");
    const from=raw.indexOf("<?>");
    await setupNative(raw,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
      expect((await currentDraftAt(from)).compiled.unassignedReferenceDraft?.parameterMeasurementSource).toBeDefined();
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Missing exact Pick start");
      const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="Rail#end");expect(ref).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
      const expected=raw.replace("<?>","Rail#end");expect(doc.getText()).toBe(expected);
      expect(patches).toEqual([{from,to:from+3,text:"Rail#end"}]);
      const compiled=await currentCompleted(expected),evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluated.errors).toEqual([]);
      expect([...evaluated.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="point"?[row.x]:[])).toEqual(scope==="module"?[20,43]:[20]);
      await undo();expect(doc.getText()).toBe(raw);
    },undefined,undefined,undefined,undefined,{namespaceTransition:true});
  });

it.each(["file","module"] as const)("#2968 registered deep transformation argument Pick (%s)",async scope=>{
  const names=Array.from({length:5},(_,i)=>"N"+i);
  const raw=["nui 1",'import "./lib.nui" as lib',...(scope==="module"?["module Shape() {"]:[]),
    ...names.map(name=>"namespace "+name+" {"),"point A=coordinate(x:0,y:0)", "point B=coordinate(x:12,y:0)",
    "point C=coordinate(x:12,y:8)", "line Rail=segment(start:A,end:B)","point Prior=from(source: Rail#end)",
    "move Rail(from: A,to: <?>)","point After=from(source: Rail#end)",...names.map(()=>"}"),
    ...(scope==="module"?["}","example {","instance One=Shape()","}"]:[]),"instance Saved=lib::Mark()"].join("\n");
  const from=raw.indexOf("<?>");
  await setupNative(raw,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
    expect((await currentDraftAt(from)).compiled.unassignedReferenceDraft).toBeDefined();
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing exact Pick start");
    const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="C");expect(ref).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
    const expected=raw.replace("<?>","C");expect(doc.getText()).toBe(expected);
    expect(patches).toEqual([{from,to:from+3,text:"C"}]);
    const compiled=await currentCompleted(expected),evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(evaluated.errors).toEqual([]);
    expect([...evaluated.computedGeometry.values()].flatMap(row=>row.name==="Prior"||row.name==="After"?row.kind==="point"?[[row.name,row.x,row.y]]:[]:[])).toEqual([["Prior",12,0],["After",24,8]]);
    await undo();expect(doc.getText()).toBe(raw);
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it.each(["none","wildcard","explicit"] as const)("#2968 registered namespace move preserves set membership (%s)",async selected=>{
  const names=Array.from({length:5},(_,i)=>"N"+i),path=names.join("::")+"::";
  const raw=["nui 1",...names.map(name=>"namespace "+name+" {"),"point P=coordinate(x:1,y:2) // keep",
    ...names.map(()=>"}"),"namespace Destination {","point Q=coordinate(x:3,y:4)","}",
    "line Reader=segment(start: "+path+"P,end:(9,8))",...(selected==="wildcard"?["group Selected="+path+"*"]:selected==="explicit"?["group Selected=["+path+"P]"]:[]),""].join("\r\n");
  const at=raw.indexOf("point P")+6;
  await setupNative(raw,at,"P",async({doc,editor,currentCompleted,rust})=>{
    const read=doc.getText.bind(doc);
    doc.getText=(range?:{start:vscode.Position;end:vscode.Position})=>{
      const text=read();return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;
    };
    const history:string[]=[];
    editor.edit.mockImplementation(async(callback,options)=>{
      expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
      const edits:Array<{from:number;to:number;replacement:string}>=[];
      callback({replace:(range:vscode.Range,replacement:string)=>edits.push({from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),replacement})});
      expect(edits.length).toBeGreaterThan(0);
      const old=doc.getText();history.push(old);
      const next=edits.sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.replacement+text.slice(edit.to),old);
      doc.setSourceText(next);doc.version++;emitDocumentChange(doc);return true;
    });
    mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    const caret=doc.positionAt(at);
    Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];
    const observe=async(text:string)=>{
      const compiled=await currentCompleted(text);
      const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);
      return [...ev.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="line"?[[row.start.x,row.start.y,row.end.x,row.end.y]]:[]);
    };
    const before=await observe(raw);expect(before).toEqual([[1,2,9,8]]);
    mocks.showQuickPick.mockImplementation(async(rows:readonly {label:string}[])=>rows.find(row=>row.label==="Destination"));
    await commandHandlerFor("nuinuiCAD.moveElementToGroup")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
    if(selected==="wildcard"){expect(doc.getText()).toBe(raw);expect(history).toEqual([]);}
    else{
      const changed=doc.getText();
      expect(changed).toContain("::Destination::P");expect(changed).toContain("// keep");
      if(selected==="explicit")expect(changed).toContain("group Selected=[::Destination::P]");
      expect(changed.replaceAll("\r\n","")).not.toContain("\n");
      expect(history).toEqual([raw]);expect(await observe(changed)).toEqual(before);
      doc.setSourceText(history.pop()!);doc.version++;emitDocumentChange(doc,1);
      expect(doc.getText()).toBe(raw);expect(await observe(raw)).toEqual(before);
    }
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it.each([false,true])("#2968 registered const conversion protects geometry sets (wildcard=%s)",async selected=>{
  const names=Array.from({length:5},(_,i)=>"N"+i),path=names.join("::")+"::";
  const raw=["nui 1",...names.map(name=>"namespace "+name+" {"),"point P=coordinate(x:1,y:2)",
    ...names.map(()=>"}"),"point Reader=offset(from: "+path+"P,dx:3,dy:4)",
    ...(selected?["group Selected="+path+"*"]:[])].join("\n");
  const at=raw.indexOf("point P")+6;
  await setupNative(raw,at,"P",async({doc,editor,currentCompleted,rust,undo})=>{
    const read=doc.getText.bind(doc);
    doc.getText=(range?:{start:vscode.Position;end:vscode.Position})=>{
      const text=read();return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;
    };
    mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    const caret=doc.positionAt(at);
    Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];
    const observe=async(text:string)=>{
      const compiled=await currentCompleted(text);
      const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);
      return [...ev.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="point"?[[row.x,row.y]]:[]);
    };
    const before=await observe(raw);expect(before).toEqual([[4,6]]);
    await commandHandlerFor("nuinuiCAD.convertGeometryToConst")!();
    if(selected){expect(doc.getText()).toBe(raw);expect(editor.edit).not.toHaveBeenCalled();}
    else {
      const changed=doc.getText();expect(changed).toContain("const P: point");expect(await observe(changed)).toEqual(before);
      await undo();expect(doc.getText()).toBe(raw);expect(await observe(raw)).toEqual(before);
    }
  },undefined,undefined,undefined,undefined,{namespaceTransition:true,nativeTransition:true});
});

it.each(["valid","set","stale"] as const)("#2968 registered bulk reference replacement through deep namespace (%s)",async mode=>{
  const names=Array.from({length:5},(_,i)=>"N"+i),path=names.join("::")+"::";
  const raw=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
    ...names.map(name=>"namespace "+name+" {"),"point C=coordinate(x:10,y:0)",...names.map(()=>"}"),
    "line Segment=segment(start: A,end:B)",...(mode==="set"?["group Selected=[A]"]:[])].join("\n");
  const at=raw.indexOf("start: A")+7;
  await setupNative(raw,at,"A",async({doc,editor,currentCompleted,rust,patches,undo})=>{
    const read=doc.getText.bind(doc);
    doc.getText=(range?:{start:vscode.Position;end:vscode.Position})=>{
      const text=read();return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;
    };
    await currentCompleted(raw);
    mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    const caret=doc.positionAt(at);
    Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];
    mocks.showQuickPick.mockImplementation(async(rows:readonly {label:string}[])=>{
      if(mode==="stale"){doc.setSourceText(raw+"\n// later");doc.version++;emitDocumentChange(doc);}
      return rows.find(row=>row.label==="C");
    });
    await commandHandlerFor("nuinuiCAD.replaceGeometryReferences")!();
    if(mode!=="valid"){expect(patches).toEqual([]);expect(doc.getText()).toBe(mode==="set"?raw:raw+"\n// later");return;}
    const expected=raw.slice(0,at)+path+"C"+raw.slice(at+1);
    expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from:at,to:at+1,text:path+"C"}]);
    const compiled=await currentCompleted(expected);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);expect([...ev.computedGeometry.values()].find(row=>row.name==="Segment")).toMatchObject({kind:"line",start:{x:10,y:0},end:{x:20,y:0}});
    await undo();expect(doc.getText()).toBe(raw);
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it("#2968 registered direct backing F2 preserves canonical identity after relocation and Undo",async()=>{
  const raw=["nui 1","namespace N {","point Extra=coordinate(x:0,y:0)","}","module Values() {","export {",
    "const Flag:boolean=true,","const Cap:number=7,","const OtherPoints:number[]=[1,4],","const Points:number[]=[3,7],",
    "const Count:number=Points.length","}","}","instance Use=Values()","point Read=coordinate(x:Use.Points.length,y:Use.Count)"].join("\r\n");
  const at=raw.indexOf("Points:number[]=[3,7]");
  await setupNative(raw,at,"Points",async({doc,currentCompleted,rust})=>{
    const initial=await currentCompleted(raw);
    const id=(document:typeof initial,name:string)=>document.statementMap.statementIdByStatementIndex?.get(document.statements.findIndex(row=>row.kind==="typedDeclaration"&&row.name===name));
    const backing=id(initial,"Points");expect(backing).toBeDefined();
    const renames=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    const edit=await renames.provideRenameEdits(doc as unknown as vscode.TextDocument,doc.positionAt(at+1) as vscode.Position,"NewPoints",undefined as never) as unknown as {
      replacements:Array<{range:{start:vscode.Position;end:vscode.Position};replacement:string}>
    };
    expect(edit?.replacements).toHaveLength(3);
    const next=edit.replacements.map(row=>({from:doc.offsetAt(row.range.start),to:doc.offsetAt(row.range.end),text:row.replacement.replace(/\r?\n/g,"\r\n")}))
      .sort((a,b)=>b.from-a.from).reduce((text,row)=>text.slice(0,row.from)+row.text+text.slice(row.to),raw);
    doc.setSourceText(next);doc.version++;emitDocumentChange(doc);
    const after=await currentCompleted(next);expect(id(after,"NewPoints")).toBe(backing);
    expect(["Flag","Cap","OtherPoints","Count"].map(name=>id(after,name))).toEqual(["Flag","Cap","OtherPoints","Count"].map(name=>id(initial,name)));
    for(const compiled of [initial,after]){
      const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);expect([...ev.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({kind:"point",x:2,y:2});
    }
    doc.setSourceText(raw);doc.version++;emitDocumentChange(doc,1);expect(id(await currentCompleted(raw),"Points")).toBe(backing);
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});


describe("#2948 registered geometry/const conversion with saved dependencies",()=>{
  const receipts=new Set<string>();
  const cases = [
    ["point", "point", "coordinate(x: 3, y: 4)", "line Edge = segment(start: Origin, end: Subject)"],
    ["point", "point", "offset(from: Tip, dx: 2, dy: 3)", ""],
    ["point", "point", "polar(from: Origin, angle: 35, distance: 4)", ""],
    ["point", "point", "between(start: Origin, end: Tip, ratio: 0.5)", ""],
    ["point", "point", "onLine(from: Baseline#start, ratio: 0.5)", ""],
    ["point", "point", "intersection(line1: Baseline, line2: Cross, index: 0)", ""],
    ["point", "point", "tangentOffset(line: Baseline, base: Origin, angle: 90, distance: 2)", ""],
    ["point", "point", "bezierExtremePoint(source: Guide, direction: 90, segmentIndex: 0)", ""],
    ["point", "point", "bezierBulgePoint(source: Guide, segmentIndex: 0)", ""],
    ["line", "line", "segment(start: Origin, end: Tip)", ""],
    ["line", "line", "polar(start: Origin, angle: 0, length: 5)", ""],
    ["line", "line", "commonTangent(first: CircleOne, second: CircleTwo, kind: @external, side: @left)", ""],
    ["line", "path", "offset(sources: [Baseline], distance: 1, side: @right, closed: false)", ""],
    ["line", "path", "join(paths: [Baseline, Continuation], closed: false)", ""],
    ["line", "path", "polyline(points: [Origin, Tip, Third], closed: false)", ""],
    ["curve", "path", "bezier(start: Origin, end: Tip, startAngle: 0, startLength: 1, endAngle: 90, endLength: 1)", ""],
    ["arc", "path", "arc(center: Origin, radius: 5, start: 0, end: 90)", ""],
    ["arc", "path", "through(point1: Origin, point2: Tip, point3: Third, start: 0, end: 90)", ""]
  ] as const;
  it.each(cases.flatMap(([category,type,call,consumer],index)=>
    ["to-const","to-drawable"].map((direction,d)=>({category,type,call,consumer,direction,route:(index+d)%2===0?"refactor":"palette"})))
  )("$category $call $direction $route",async ({category,type,call,consumer,direction,route})=>{
    const drawable=category+" Subject";
    const constant="const Subject: "+type;
    const from=direction==="to-const"?drawable:constant;
    const to=direction==="to-const"?constant:drawable;
    const declaration=from+" = "+call;
    const raw=[
  "nui 1", 'import "./lib.nui" as lib', "instance Foreign = lib::External()", "point Origin = coordinate(x: 0, y: 0)", "point Tip = coordinate(x: 3, y: 4)",
  "point Third = coordinate(x: 5, y: 1)",
  "line Baseline = segment(start: Origin, end: (10, 0))",
  "line Cross = segment(start: (4, -3), end: (4, 6))",
  "line Continuation = segment(start: (10, 0), end: (14, 3))",
  "curve Guide = bezier(start: Origin, end: (10, 0), startAngle: 90, startLength: 8, endAngle: -90, endLength: 8)",
  "arc CircleOne = arc(center: Origin, radius: 2, start: 0, end: 360)",
  "arc CircleTwo = arc(center: (10, 0), radius: 2, start: 0, end: 360)", declaration, consumer
].join("\n");
    const library="nui 1\nexport module External(){\n point Independent=coordinate(x:100,y:200)\n export {Independent}\n}\n";
    const at=raw.indexOf("Subject");
    await setupNative(raw,at,"Subject",async ({doc,editor,currentCompleted,rust,patches,undo,redo,savedPath})=>{
      const read=doc.getText.bind(doc);
      doc.getText=(range?:vscode.Range)=>{
        const text=read();return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;
      };
      mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
      const caret=doc.positionAt(at);
      Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];
      const observe=async(text:string,drawn:boolean)=>{
        const compiled=await currentCompleted(text);
        const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);expect(ev.geometryValueErrors??[]).toEqual([]);
        const rows=[...ev.computedGeometry.values()];
        expect(rows.filter(row=>row.name==="Subject")).toHaveLength(drawn?1:0);
        expect(rows.find(row=>row.name==="Independent")).toMatchObject({kind:"point",x:100,y:200});
        const edge=rows.find(row=>row.name==="Edge");
        if(consumer)expect(edge).toMatchObject({kind:"line",start:{x:0,y:0},end:{x:3,y:4},length:5});
        // The consumer endpoint switches representation, while its owner and
        // actual coordinates remain. Unrelated identities and values are exact.
        return rows.filter(row=>row.name!=="Subject").sort((a,b)=>a.elementId.localeCompare(b.elementId))
          .map(row=>row.name==="Edge"?{id:row.elementId,name:row.name}:row);
      };
      const before=await observe(raw,direction==="to-const");
      const command=direction==="to-const"?"nuinuiCAD.convertGeometryToConst":"nuinuiCAD.convertConstToDrawableGeometry";
      const provider=mocks.codeActionRegistrations.find(row=>row.providedCodeActionKinds.includes("refactor.rewrite"))!.provider as vscode.CodeActionProvider;
      const actions=await provider.provideCodeActions(doc as unknown as vscode.TextDocument,undefined as never,
        {diagnostics:[],triggerKind:1 as vscode.CodeActionTriggerKind,only:"refactor" as unknown as vscode.CodeActionKind},
        {isCancellationRequested:false} as vscode.CancellationToken) as vscode.CodeAction[];
      const conversion=actions.filter(action=>["nuinuiCAD.convertGeometryToConst","nuinuiCAD.convertConstToDrawableGeometry"].includes(action.command?.command??""));
      expect(conversion.map(action=>action.command?.command)).toEqual([command]);
      await commandHandlerFor(command)!(...(route==="refactor"?conversion[0]!.command!.arguments??[]:[]));
      expect(doc.getText()).toBe(raw.replace(from,to));expect(patches).toHaveLength(1);
      expect(await observe(doc.getText(),direction!=="to-const")).toEqual(before);
      await undo();expect(doc.getText()).toBe(raw);expect(await observe(raw,direction==="to-const")).toEqual(before);
      await redo();expect(doc.getText()).toBe(raw.replace(from,to));
      expect(await observe(doc.getText(),direction!=="to-const")).toEqual(before);
      expect(readFileSync(savedPath,"utf8")).toBe(library);
      receipts.add(category+"."+call.slice(0,call.indexOf("("))+"/"+direction);
    },undefined,undefined,library,undefined,{namespaceTransition:true,nativeTransition:true});
  },60000);
  afterAll(()=>{
    expect(receipts.size).toBe(36);
  });
});

it("#3046 registered geometry/const conversion with nested dynamic carry and saved Module",async()=>{
  const raw=["nui 1",'import "./lib.nui" as lib',"point Subject=coordinate(x:3,y:4)","instance Foreign=lib::External(anchor:Subject)","for i in range(min:1,max:3,step:1) carry sum:number=0 {"," const K:number=sum+i"," for j in range(min:0,max:K,step:1) {","  point P=coordinate(x:K,y:j)"," }"," next sum=K","}"].join("\n");
  const library="nui 1\nexport module External(anchor:point){\n point Independent=offset(from:anchor,dx:100,dy:200)\n export {Independent}\n}\n";
  const at=raw.indexOf("Subject");
  await setupNative(raw,at,"Subject",async({doc,editor,currentCompleted,rust,patches,undo,redo,savedPath})=>{
    const read=doc.getText.bind(doc);
    doc.getText=(range?:vscode.Range)=>{const text=read();return range?text.slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):text;};
    mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    const select=()=>{const caret=doc.positionAt(doc.getText().indexOf("Subject"));Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];};
    const observe=async(text:string)=>{
      const compiled=await currentCompleted(text);
      const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);expect(ev.geometryValueErrors??[]).toEqual([]);
      const rows=[...ev.computedGeometry.values()];
      const template=compiled.document.elements.find(row=>row.name==="P")!;
      expect(ev.forGroupGeneratedRows?.filter(row=>row.templateElementId===template.id)).toHaveLength(13);
      expect(rows.find(row=>row.name==="Independent")).toMatchObject({kind:"point",x:103,y:204});
      return rows.filter(row=>row.name!=="Subject").map(row=>row.kind==="point"?[row.name,row.x,row.y]:row.name);
    };
    const baseline=await observe(raw);
    const changed=raw.replace("point Subject","const Subject: point");
    select();await commandHandlerFor("nuinuiCAD.convertGeometryToConst")!();
    expect(doc.getText()).toBe(changed);expect(patches).toHaveLength(1);
    expect(await observe(changed)).toEqual(baseline);
    await undo();expect(doc.getText()).toBe(raw);
    await redo();expect(doc.getText()).toBe(changed);
    expect(await observe(changed)).toEqual(baseline);
    select();await commandHandlerFor("nuinuiCAD.convertConstToDrawableGeometry")!();
    expect(doc.getText(),JSON.stringify(mocks.showWarningMessage.mock.calls)).toBe(raw);expect(await observe(raw)).toEqual(baseline);
    expect(readFileSync(savedPath,"utf8")).toBe(library);
  },undefined,undefined,library,undefined,{namespaceTransition:true,nativeTransition:true});
},60000);
