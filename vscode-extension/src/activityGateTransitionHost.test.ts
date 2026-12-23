import { expect, it, vi } from "vitest";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { mocks, commandHandlerFor, emitDocumentChange } from "./extensionTestFixture";
import * as vscode from "vscode";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";

// Registered editor and saved-graph authority, not the standalone parser.
// A fatal source still owns its caret and exact gate location, but has no
// executable/formal document. Removing the gate must never happen via Step.
it.each([false,true])("rejects a retired source gate without native Step fallback (saved graph=%s)",async saved=>{
  const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
    "namespace N {","point P=coordinate(x:1,y:2,","  enabled:false)","}"].join("\r\n");
  const position=source.indexOf("false");
  await setupNative(source,position,"false",async({doc,editor,host,currentCompleted,rust,patches})=>{
    const native=doc as unknown as vscode.TextDocument;
    const collection=mocks.diagnosticCollections.find(item=>item.name==="nuinuiCAD")!;
    const rows=await vi.waitFor(()=>{
      const rows=(collection.entries.get(native.uri.toString())??[]) as vscode.Diagnostic[];
      expect(rows).toHaveLength(1);return rows;
    });
    expect(rows[0]).toMatchObject({severity:vscode.DiagnosticSeverity.Error,code:"retired-activity-element-enabled"});
    expect(rows[0]!.message).toContain("enabled");
    expect([doc.offsetAt(rows[0]!.range.start),doc.offsetAt(rows[0]!.range.end)]).toEqual([source.indexOf("enabled:"),source.indexOf("enabled:")+7]);
    const state=host.diagnosticsStateFor(native);
    if(state.status==="current"&&state.owner==="multi-document")expect(state.snapshot.formalOutput?.compiled?.document??null).toBeNull();
    expect(await host.languageSemanticSnapshotFor(native)).not.toMatchObject({compiled:{document:expect.anything()}});
    mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    const caret=doc.positionAt(position+1);
    Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];
    await commandHandlerFor("nuinuiCAD.stepSourceValueForward")!();
    expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    const valid=source.replace(",\r\n  enabled:false","");
    // Simulate an explicit user edit, not an automatic migration.
    doc.setSourceText(valid);doc.version++;emitDocumentChange(doc);
    const compiled=await currentCompleted(valid);
    const evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(evaluated.errors).toEqual([]);
    expect([...evaluated.computedGeometry.values()].find(row=>row.name==="P")).toMatchObject({kind:"point",x:1,y:2});
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it("filters retired completion/signature attributes but preserves Module argument names and real control evaluation",async()=>{
  const source=["nui 1","module M(enabled:boolean,visible:boolean) {","if(enabled) {","namespace N {",
    "point P=coordinate(x:3,y:4)","}","}","}","example {","instance First=M(enabled:true,visible:false)",
    "instance Other=M(enabled:false,visible:true)","}"].join("\n");
  const pos=source.indexOf("coordinate(x:")+"coordinate(".length;
  await setupNative(source,pos,"",async({doc,currentCompleted,rust})=>{
    const compiled=await currentCompleted(source);
    const native=doc as unknown as vscode.TextDocument,token={isCancellationRequested:false} as vscode.CancellationToken;
    const provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
    const complete=async(offset:number)=>{
      const result=await provider.provideCompletionItems(native,doc.positionAt(offset) as vscode.Position,token,{triggerKind:0,triggerCharacter:undefined});
      return (Array.isArray(result)?result:result?.items)?.map(item=>item.label)??[];
    };
    const signature=mocks.signatureHelpRegistrations[0]!.provider as vscode.SignatureHelpProvider;
    const help=async(offset:number)=>signature.provideSignatureHelp(native,doc.positionAt(offset) as vscode.Position,token,undefined as never);
    expect(await complete(pos)).not.toContain("enabled");
    expect(await complete(pos)).not.toContain("visible");
    const coordinateHelp=await help(pos);
    expect(coordinateHelp?.signatures[0]?.label).toContain("coordinate");
    expect(coordinateHelp?.signatures[0]?.label).not.toMatch(/enabled|visible/);
    const moduleHelp=await help(source.indexOf("M(enabled:true")+"M(".length);
    expect(moduleHelp?.signatures[0]?.label).toMatch(/enabled.*visible/);
    const evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(evaluated.errors).toEqual([]);
    expect([...evaluated.computedGeometry.values()].filter(row=>row.name==="P")).toEqual([expect.objectContaining({kind:"point",x:3,y:4})]);
    expect(doc.getText()).toBe(source);
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it("saved dependency gate is reported at its owning file and never materialized through the caller",async()=>{
  const source='nui 1\nimport "./lib.nui" as lib\ninstance Saved=lib::M()';
  const library="nui 1\nexport module M() {\npoint P=coordinate(x:1,y:2,visible:false)\n}";
  await setupNative(source,source.indexOf("lib::M"),"lib::M",async({doc,host,savedPath,patches})=>{
    const native=doc as unknown as vscode.TextDocument;
    const state=host.diagnosticsStateFor(native);
    expect(state.status).toBe("current");
    if(state.status!=="current"||state.owner!=="multi-document")throw Error("Missing saved graph diagnostics");
    expect(state.snapshot.formalOutput?.compiled?.document??null).toBeNull();
    expect(state.snapshot.compiled?.document??null).toBeNull();
    const diagnostic=state.snapshot.diagnostics.find(row=>row.code==="retired-activity-element-visible");
    expect(diagnostic).toBeDefined();
    expect(diagnostic?.location.source.kind).toBe("dependency-saved");
    expect(diagnostic?.location.range).toEqual({from:library.indexOf("visible:"),to:library.indexOf("visible:")+7});
    const dependency=state.snapshot.graph.nodes.get(diagnostic!.location.source.documentId);
    expect(dependency?.artifact.source.normalizedSource).toBe(library);
    expect(savedPath.endsWith("/lib.nui")).toBe(true);
    expect(patches).toEqual([]);
    expect(doc.getText()).toBe(source);
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});
