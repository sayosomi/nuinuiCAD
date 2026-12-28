import { documentFor,editorFor,mocks,setup,waitForRegisteredSourceDiagnostics } from "./extensionTestFixture";
import { activate as activateProductionEntry } from "./extensionEntry";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";
import { identifierConstructionBase,identifierConstructionProofs,identifierBuiltinProofs,identifierStructuredProofs,identifierAdditionalStructuredProofs,identifierIndexedAndLocalProofs } from "../../packages/nui-language/test-support/identifierConstructionProofs";
import { authoredInventory } from "../../packages/nui-language/test-support/identifierAuthoredInventory";
import { ledger } from "../../packages/nui-language/test-support/identifierOperationLedger";
import * as vscode from "vscode";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { expect,it } from "vitest";
import { mkdtemp,writeFile,rm } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const cases=[...identifierConstructionProofs,...identifierBuiltinProofs,...identifierStructuredProofs,...identifierAdditionalStructuredProofs,...identifierIndexedAndLocalProofs];
const casesByRole = new Map<string,Set<string>>();
for(const fixture of cases)for(const role of fixture.roles){
  const ids=casesByRole.get(role)??new Set<string>();ids.add(fixture.id);casesByRole.set(role,ids);
}
const rootCases=cases.flatMap(proof=>[false,true].map(saved=>({proof,saved,scope:"root" as const})));
const deepCases=[...identifierConstructionProofs,...identifierBuiltinProofs].flatMap(proof=>
  (["namespace","module"] as const).map(scope=>({proof,saved:true,scope})));
type ScopeCase=(typeof rootCases)[number]|(typeof deepCases)[number];
const verifiedScopes:ScopeCase[]=[];
it.each([...rootCases,...deepCases])(
  "#3000 registered rename role $proof.id saved=$saved scope=$scope",async({proof,saved,scope})=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-3000-role-")));
  const path=join(folder,"root.nui");
  const base=(proof.base??identifierConstructionBase).replace(/^nui 1\n?/,"");
  const body=[base,proof.source].filter(Boolean).join("\n");
  const raw=["nui 1",...(scope==="namespace"?["namespace A {","namespace B {","namespace C {","namespace D {","namespace E {",body,"}","}","}","}","}"]:
    scope==="module"?["module Wrapper() {","namespace A {","namespace B {","namespace C {","namespace D {","namespace E {",body,"}","}","}","}","}","}","instance First=Wrapper()","instance Second=Wrapper()"]:[body])].join("\n");
  const source=saved?raw.replace("nui 1",'nui 1\nimport "./external.nui" as extAudit'):raw;
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);
    if(saved)await writeFile(join(folder,"external.nui"),"nui 1\nexport module Anchor() {\npoint AnchorPoint=coordinate(x:0,y:0)\n}");
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const getText=doc.getText;doc.getText=(range?:vscode.Range)=>range?getText().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):getText();
    const native=doc as unknown as vscode.TextDocument;
    context=setup(false,editorFor(doc),[doc],undefined,undefined,activateProductionEntry);
    const host=activeVscodeMultiDocumentHost()!;
    const state=await waitForRegisteredSourceDiagnostics(host,doc);
    const compiled=(await host.languageSemanticSnapshotFor(native))?.compiled??compileDslDocument(source,{sourceRevision:doc.version,stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    expect(state.status).toBe("current");
    if(saved)expect(state.owner).toBe("multi-document");
    const provider=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    const tokens=new Set(proof.identifiers??[...proof.source.matchAll(/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent|P|Q|R|Edge|Cross|Curve|Circle|OtherCircle|v)\b/g)].map(match=>match[0]));
    expect(tokens.size).toBeGreaterThan(0);
    for(const token of tokens){
      const ranges=[...source.matchAll(new RegExp("\\b"+token+"\\b","g"))].map(match=>[match.index!,match.index!+token.length] as const);
      const expected=ranges.map(([from,to])=>[from,to,"Renamed"+token]);
      const excluded=proof.readOnly?.includes(token)||proof.knownExternalGap?.includes(token);
      for(const caret of ranges.slice(0,2)){
        const position=doc.positionAt(caret[0]+Math.min(1,token.length-1)) as unknown as vscode.Position;
        let result:unknown;
        try{result=await provider.provideRenameEdits(native,position,"Renamed"+token,undefined as never);}
        catch(error){if(!excluded)throw error;}
        const replacements=(result as {replacements?:Array<{uri:vscode.Uri;range:vscode.Range;replacement:string}>}|undefined)?.replacements;
        if(excluded){expect(replacements??[]).toEqual([]);continue;}
        expect(replacements,`${proof.id}: ${token} at ${caret[0]}`).toBeDefined();
        expect(replacements!.every(row=>row.uri.toString()===doc.uri.toString())).toBe(true);
        const actual=replacements!.map(row=>[doc.offsetAt(row.range.start),doc.offsetAt(row.range.end),row.replacement]).sort(([a],[b])=>Number(a)-Number(b));
        expect(actual,`${proof.id}: ${token} at ${caret[0]}`).toEqual(expected);
        expect(doc.getText()).toBe(source);
      }
    }
  }finally{
    context?.subscriptions.forEach(item=>item.dispose());
    await rm(folder,{recursive:true,force:true});
  }
  verifiedScopes.push({proof,saved,scope} as ScopeCase);
},30000);

type ManualCase={id:string;roles:readonly string[];coreProof:string;root:string;lib?:string;starts:readonly {file:"root.nui"|"lib.nui";context:string;token:string;rootAfter:string;libAfter?:string}[]};
const shorthandRoot=["nui 1","module Maker() {","point Origin=coordinate(x:2,y:3)","export { Origin }","}","instance Shape=Maker()","point Read=offset(from:Shape.Origin,dx:1,dy:2)"].join("\n");
const parameterRoot=["nui 1","module Maker(Width:number) {","point Read=coordinate(x:Width,y:0)","export { Read }","}","instance Shape=Maker(Width:5)"].join("\n");
const directFixture=identifierAdditionalStructuredProofs.find(item=>item.id==="structure.public-layer-and-direct-const")!;
const directRoot=directFixture.base+"\n"+directFixture.source;
const aliasRoot=["nui 1",'import "./lib.nui" as Library',"export Library::Maker","instance Shape=Library::Maker()"].join("\n");
const aliasLib=["nui 1","export module Maker() {","point P=coordinate(x:1,y:2)","export { P }","}"].join("\n");
const aliasAfter=aliasRoot.replaceAll("Library","RenamedLibrary");
const crossRoot=aliasRoot.replaceAll("Maker","RenamedMaker"),crossLib=aliasLib.replace("module Maker","module RenamedMaker");
const sewingLib=[
  "nui 1",
  "export fabric Cloth(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
  "export module Pattern() {","line Edge=segment(start:(0,0),end:(8,0))",
  "panel Cut(outline:[rim:Edge],marks:[pin:Edge#start])","export { Cut }","}"
].join("\n");
const sewingRoot=[
  "nui 1",'import "./lib.nui" as kit',"instance item=kit::Pattern()",
  "assembly Toy(fabric:kit::Cloth,front:Front) {","piece Front(panel:item.Cut)","piece Back(panel:item.Cut)",
  "sew Join(a:[Front.rim],b:[Back.rim],match:[(Front.pin,Back.pin)])",
  "chamber Main(parts:[Front,Back],pressurePa:100)","}"
].join("\n");
const artworkRoot=[
  "nui 1",'import "./lib.nui" as kit',
  "line Edge=segment(start:(0,0),end:(8,0))","panel Cut(outline:[rim:Edge],marks:[pin:Edge#start])",
  "layer Ink","line Stroke in Ink=segment(start:(0,0),end:(8,0))","group Art = [Stroke]",
  "assembly Toy(fabric:kit::Cloth,front:Front) {","piece Front(panel:Cut)","piece Back(panel:Cut)",
  "texture Design(target:Front,source:Art,layers:[Ink],order:[Stroke])",
  "sew Join(a:[Front.rim],b:[Back.rim])","chamber Main(parts:[Front,Back],pressurePa:100)","}"
].join("\n");
const manualCases:readonly ManualCase[]=[
  {id:"sewing-artwork",coreProof:"sewing-source-identities",roles:["statement.sewing.sewing-argument"],
    root:artworkRoot,lib:sewingLib.split("\nexport module")[0]!,starts:[
      {file:"root.nui",context:"pin:Edge",token:"Edge",rootAfter:artworkRoot.replaceAll("Edge","RenamedEdge")},
      {file:"root.nui",context:"source:Art",token:"Art",rootAfter:artworkRoot.replaceAll("Art","RenamedArt")},
      {file:"root.nui",context:"layers:[Ink",token:"Ink",rootAfter:artworkRoot.replaceAll("Ink","RenamedInk")},
      {file:"root.nui",context:"order:[Stroke",token:"Stroke",rootAfter:artworkRoot.replaceAll("Stroke","RenamedStroke")}
    ]},
  {id:"sewing-pieces-and-fields",coreProof:"sewing-source-identities",
    roles:["lexical.sewing","statement.sewing.name","statement.sewing.panel-member","statement.sewing.sewing-argument"],
    root:sewingRoot,lib:sewingLib,starts:[
      {file:"root.nui",context:"piece Front",token:"Front",rootAfter:sewingRoot.replaceAll("Front","RenamedFront")},
      {file:"root.nui",context:"Front.rim",token:"Front",rootAfter:sewingRoot.replaceAll("Front","RenamedFront")},
      {file:"lib.nui",context:"rim:Edge",token:"rim",rootAfter:sewingRoot.replaceAll(".rim",".Renamedrim"),
        libAfter:sewingLib.replace("rim:Edge","Renamedrim:Edge")},
      {file:"root.nui",context:"Back.pin",token:"pin",rootAfter:sewingRoot.replaceAll(".pin",".Renamedpin"),
        libAfter:sewingLib.replace("pin:Edge","Renamedpin:Edge")},
      {file:"root.nui",context:"kit::Cloth",token:"Cloth",rootAfter:sewingRoot.replace("kit::Cloth","kit::RenamedCloth"),
        libAfter:sewingLib.replace("fabric Cloth","fabric RenamedCloth")}
    ]},
  {id:"module-shorthand-explicit",coreProof:"shorthand-backed-public",roles:["statement.moduleExportBlock.shorthand"], root:shorthandRoot,starts:[
    {file:"root.nui",context:"point Origin",token:"Origin",rootAfter:shorthandRoot.replace("point Origin","point RenamedOrigin").replace("export { Origin }","export { Origin: RenamedOrigin }")},
    {file:"root.nui",context:"Shape.Origin",token:"Origin",rootAfter:shorthandRoot.replace("export { Origin }","export { RenamedOrigin: Origin }").replace("Shape.Origin","Shape.RenamedOrigin")}
  ]},
  {id:"module-direct-const",coreProof:"direct-const-backed-public",roles:["statement.moduleExportBlock.direct-const"],root:directRoot,starts:[
    {file:"root.nui",context:"const Count:number=Width",token:"Count",rootAfter:directRoot.replace("const Count:number=Width","Count: RenamedCount").replace("  export {","  const RenamedCount:number=Width\n  export {")},
    {file:"root.nui",context:"Shape.Count",token:"Count",rootAfter:directRoot.replace("const Count:number=Width","RenamedCount: Count").replace("  export {","  const Count:number=Width\n  export {").replace("Shape.Count","Shape.RenamedCount")}
  ]},
  {id:"module-parameter-label",coreProof:"named-module-argument",roles:["statement.moduleInstance.argument-label","module.moduleParameter","moduleArgumentField.label"],root:parameterRoot,starts:[
    {file:"root.nui",context:"Maker(Width:number",token:"Width",rootAfter:parameterRoot.replaceAll("Width","RenamedWidth")},
    {file:"root.nui",context:"Maker(Width:5)",token:"Width",rootAfter:parameterRoot.replaceAll("Width","RenamedWidth")}
  ]},
  {id:"graph-import-alias",coreProof:"scoped-import-alias-rename",roles:["statement.import.alias","lexical.import"],root:aliasRoot,lib:aliasLib,starts:[
    {file:"root.nui",context:"as Library",token:"Library",rootAfter:aliasAfter},
    {file:"root.nui",context:"Shape=Library",token:"Library",rootAfter:aliasAfter}
  ]},
  {id:"graph-reexport-alias",coreProof:"saved-import-alias-and-reexport",roles:["statement.fileReExport.import-alias"],root:aliasRoot,lib:aliasLib,starts:[
    {file:"root.nui",context:"export Library",token:"Library",rootAfter:aliasAfter}
  ]},
  {id:"graph-reexport-member",coreProof:"saved-import-alias-and-reexport",roles:["statement.fileReExport.exported-name"],root:aliasRoot,lib:aliasLib,starts:[
    {file:"lib.nui",context:"module Maker",token:"Maker",rootAfter:crossRoot,libAfter:crossLib},
    {file:"root.nui",context:"export Library::Maker",token:"Maker",rootAfter:crossRoot,libAfter:crossLib}
  ]}
];
const verifiedManual:ManualCase[]=[];
it.each(manualCases)("#3000 registered indirect role $id",async fixture=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-3000-manual-role-")));
  let context:ReturnType<typeof setup>|undefined;
  const originalFindFiles=Object.getOwnPropertyDescriptor(vscode.workspace,"findFiles");
  try{
    const sources=new Map<string,string>([["root.nui",fixture.root],...(fixture.lib!==undefined?[["lib.nui",fixture.lib] as const]:[])]);
    const docs=new Map<string,ReturnType<typeof documentFor>>();
    for(const [file,text] of sources){
      const path=join(folder,file);await writeFile(path,text);
      const doc=documentFor(path,`file://${path}`,text);doc.languageId="nui";
      const getText=doc.getText;doc.getText=(range?:vscode.Range)=>range?getText().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):getText();
      docs.set(file,doc);
    }
    Object.defineProperty(vscode.workspace,"findFiles",{configurable:true,value:async()=>[...docs.values()].map(doc=>doc.uri)});
    context=setup(false,editorFor(docs.get(fixture.starts[0]!.file)!),[...docs.values()],undefined,undefined,activateProductionEntry);
    const host=activeVscodeMultiDocumentHost()!;
    for(const doc of docs.values())await waitForRegisteredSourceDiagnostics(host,doc);
    const provider=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    for(const start of fixture.starts){
      const doc=docs.get(start.file)!,text=sources.get(start.file)!;
      const offset=text.indexOf(start.context)+start.context.indexOf(start.token);
      expect(text.slice(offset,offset+start.token.length)).toBe(start.token);
      const pos=doc.positionAt(offset+1) as unknown as vscode.Position;
      const result=await provider.provideRenameEdits(doc as unknown as vscode.TextDocument,pos,"Renamed"+start.token,undefined as never) as unknown as {replacements:Array<{uri:vscode.Uri;range:vscode.Range;replacement:string}>};
      expect(result?.replacements.length).toBeGreaterThan(0);
      expect(result.replacements.every(row=>[...docs.values()].some(document=>document.uri.toString()===row.uri.toString()))).toBe(true);
      for(const [file,document] of docs){
        const original=sources.get(file)!;
        const replacements=result.replacements.filter(row=>row.uri.toString()===document.uri.toString()).map(row=>({from:document.offsetAt(row.range.start),to:document.offsetAt(row.range.end),text:row.replacement})).sort((a,b)=>b.from-a.from);
        const next=replacements.reduce((value,row)=>value.slice(0,row.from)+row.text+value.slice(row.to),original);
        expect(next).toBe(file==="root.nui"?start.rootAfter:start.libAfter??fixture.lib);
        expect(document.getText()).toBe(original);
      }
    }
  }finally{
    context?.subscriptions.forEach(item=>item.dispose());
    if(originalFindFiles)Object.defineProperty(vscode.workspace,"findFiles",originalFindFiles);else Reflect.deleteProperty(vscode.workspace,"findFiles");
    await rm(folder,{recursive:true,force:true});
  }
  verifiedManual.push(fixture);
},30000);

// The Core registry already classifies the DSL. Here we bind the actual Host
// fixtures to that exact classification, with explicit carrier equivalence
// for roles whose identifier is nested in a tested concrete operand.
const indirect:Record<string,string>={
  "lexical.sewing":"sewing-pieces-and-fields",
  "statement.sewing.name":"sewing-pieces-and-fields",
  "statement.sewing.panel-member":"sewing-pieces-and-fields",
  "statement.sewing.sewing-argument":"sewing-artwork",
  "statement.moduleExportBlock.shorthand":"module-shorthand-explicit",
  "statement.moduleExportBlock.direct-const":"module-direct-const",
  "statement.import.alias":"graph-import-alias",
  "statement.fileReExport.import-alias":"graph-reexport-alias",
  "statement.fileReExport.exported-name":"graph-reexport-member",
  "statement.moduleInstance.argument-label":"module-parameter-label",
  "lexical.import":"graph-import-alias",
  "module.moduleParameter":"module-parameter-label",
  "moduleArgumentField.label":"module-parameter-label",
  "statement.transformation.argument":"construction.transformation.move.from-to-scale-angleDeg",
  "scalar.call.argument":"builtin.pathDistance.0",
  "typed.call.argument":"builtin.pathDistance.0",
  "positionalArgField.expression":"builtin.distance.0",
  "namedArgField.expression":"builtin.spreadAngle.0",
  "parameterKind.number":"construction.point.coordinate.x-y",
  "parameterKind.boolean":"construction.point.intersection.line1-line2-index-extensions",
  "parameterKind.choice":"construction.line.commonTangent.first-second-kind-side",
  "parameterKind.text":"construction.text.label.text-anchor-size-angleDeg",
  "parameterKind.reference":"construction.point.offset.from-dx-dy",
  "parameterKind.lineReference":"construction.line.from.source",
  "parameterKind.lineReferenceList":"construction.line.join.paths-closed",
  "parameterKind.pointReferenceList":"construction.line.polyline.points-closed",
  "parameterKind.lineEndpointReference":"construction.arc.corner.end1-end2-radius-index",
  "special.intermediates":"construction.curve.bezier.start-end-startAngle-startLength-endAngle-endLength-intermediates",
  "special.points":"construction.line.polyline.points-closed"
};
const checkScopes=(scopes:readonly ScopeCase[])=>{
  const keys=new Set(scopes.map(item=>JSON.stringify([item.proof.id,item.saved,item.scope])));
  for(const proof of cases)for(const saved of [false,true]){
    if(!keys.has(JSON.stringify([proof.id,saved,"root"])))throw Error("missing root rename scope "+proof.id);
  }
  for(const proof of [...identifierConstructionProofs,...identifierBuiltinProofs])for(const scope of ["namespace","module"]){
    if(!keys.has(JSON.stringify([proof.id,true,scope])))throw Error("missing deep rename scope "+proof.id);
  }
};
const checkHostLedger=(inventory:readonly {id:string;shape:string}[],fixtureIds:ReadonlySet<string>,carriers:Record<string,string>)=>{
  const rows=new Map(ledger.map(row=>[row.id,row]));
  for(const role of inventory){
    const row=rows.get(role.id);
    if(!row||row.shape!==role.shape)throw Error("unclassified role "+role.id);
    const disposition=row.operations.rename;
    if(disposition.status==="not-applicable"||disposition.status==="external-gap")continue;
    if(disposition.status!=="shared-proven")throw Error("unproven rename "+role.id);
    const direct=casesByRole.get(role.id);
    if(direct?.size&&[...direct].some(id=>fixtureIds.has(id)))continue;
    const carrier=carriers[role.id];
    if(!carrier||!fixtureIds.has(carrier))throw Error("missing registered rename proof "+role.id);
    const manualProof=manualCases.find(row=>row.id===carrier);
    if(manualProof?(!manualProof.roles.includes(role.id)||manualProof.coreProof!==disposition.evidence):carrier!==disposition.evidence)
      throw Error("unrelated registered rename proof "+role.id);
  }
};
it("#3000 complete role ledger requires actual registered fixture or explicit carrier",()=>{
  // Only actual successful test bodies can contribute evidence. Removing a
  // test registration or skipping a fixture leaves its required role/scope
  // absent even if the declaration/census arrays still contain it.
  const ids=new Set([...verifiedScopes.map(item=>item.proof.id),...verifiedManual.map(item=>item.id)]);
  expect(()=>checkScopes(verifiedScopes)).not.toThrow();
  expect(()=>checkScopes(verifiedScopes.filter(item=>item.proof.id!==rootCases[0]!.proof.id||item.saved!==rootCases[0]!.saved||item.scope!==rootCases[0]!.scope))).toThrow("missing root rename scope");
  expect(()=>checkScopes(verifiedScopes.filter(item=>item.proof.id!==deepCases[0]!.proof.id||item.saved!==deepCases[0]!.saved||item.scope!==deepCases[0]!.scope))).toThrow("missing deep rename scope");
  expect(()=>checkHostLedger(authoredInventory(),ids,indirect)).not.toThrow();
  expect(()=>checkHostLedger([...authoredInventory(),{id:"future",shape:"operand"}],ids,indirect)).toThrow("unclassified role");
  expect(()=>checkHostLedger(authoredInventory(),new Set(),indirect)).toThrow("missing registered rename proof");
  const withoutAlias={...indirect};delete withoutAlias["lexical.import"];
  expect(()=>checkHostLedger(authoredInventory(),ids,withoutAlias)).toThrow("missing registered rename proof lexical.import");
  expect(()=>checkHostLedger(authoredInventory(),ids,{...indirect,"lexical.import":"module-direct-const"})).toThrow("unrelated registered rename proof lexical.import");
  expect(()=>checkHostLedger(authoredInventory(),new Set([...ids].filter(id=>id!=="module-shorthand-explicit")),indirect)).toThrow("missing registered rename proof statement.moduleExportBlock.shorthand");
  expect(()=>checkHostLedger(authoredInventory(),ids,{...indirect,"positionalArgField.expression":"builtin.pathDistance.0"})).toThrow("unrelated registered rename proof positionalArgField.expression");
});

it("#3000 refuses a graph alias edit after its saved dependency changes",async()=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-alias-stale-")));
  const source=["nui 1",'import "./lib.nui" as Old',"namespace Inner {","const New:number=2","instance Shape=Old::Maker()","}"].join("\n");
  const path=join(folder,"root.nui"),dependency=join(folder,"lib.nui");
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(dependency,aliasLib);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const read=doc.getText;doc.getText=(range?:vscode.Range)=>range?read().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):read();
    context=setup(false,editorFor(doc),[doc],undefined,undefined,activateProductionEntry);
    const host=activeVscodeMultiDocumentHost()!;
    await waitForRegisteredSourceDiagnostics(host,doc);
    const provider=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    const pos=doc.positionAt(source.indexOf("Old::Maker")+1) as unknown as vscode.Position;
    const native=doc as unknown as vscode.TextDocument;
    expect(await provider.prepareRename!(native,pos,undefined as never)).toBeDefined();
    await writeFile(dependency,aliasLib.replace("module Maker","module Other"));
    let result:unknown;
    try{result=await provider.provideRenameEdits(native,pos,"New",undefined as never);}catch{result=undefined;}
    expect(result).toBeUndefined();
    expect(doc.getText()).toBe(source);
  }finally{context?.subscriptions.forEach(item=>item.dispose());await rm(folder,{recursive:true,force:true});}
},20000);
