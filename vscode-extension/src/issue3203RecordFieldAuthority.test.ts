import { documentFor, editorFor, mocks, setup, waitForRegisteredSourceDiagnostics, type TestDocument } from "./extensionTestFixture";
import * as vscode from "vscode";
import { expect, it } from "vitest";
import { realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activate as activateProductionEntry } from "./extensionEntry";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";
type SourceFile = "root.nui" | "lib.nui" | "facade.nui";
type ExpectedEdit = { file: SourceFile; from: number; to: number; text: string };
type RawEdit = { uri: vscode.Uri; range: vscode.Range; replacement: string };
const occurrence = (file: SourceFile, source: string, context: string, token: string, replacement: string): ExpectedEdit => {
  const offset = source.indexOf(context);
  const relative = context.indexOf(token);
  if (offset < 0 || relative < 0 || source.indexOf(context, offset + 1) >= 0) throw Error(`Ambiguous fixture token ${context}`);
  return { file, from: offset + relative, to: offset + relative + token.length, text: replacement };
};
const sorted = (edits: ExpectedEdit[]) => edits.sort((a,b)=>a.file.localeCompare(b.file)||a.from-b.from);
const rename = async (texts: Partial<Record<SourceFile,string>>, starts: readonly ExpectedEdit[], expected: ExpectedEdit[], collision="other",
  staleSaved?: Partial<Record<SourceFile,string>>, expectRefusal = false, requiredDiagnostic?:{file:SourceFile;code:string}) => {
  const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-3000-f2-ownership-")));
  let context: ReturnType<typeof setup> | undefined;
  const previousFindFiles = Object.getOwnPropertyDescriptor(vscode.workspace,"findFiles");
  try {
    const docs = new Map<SourceFile,TestDocument>();
    for (const file of Object.keys(texts) as SourceFile[]) {
      const path=join(directory,file), source=texts[file]!;
      await writeFile(path,staleSaved?.[file]??source);
      const doc=documentFor(path,`file://${path}`,source);
      doc.languageId="nui";
      if(staleSaved?.[file]!==undefined)doc.isDirty=true;
      const original=doc.getText;
      doc.getText=(range?:vscode.Range)=>range?original().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):original();
      docs.set(file,doc);
    }
    Object.defineProperty(vscode.workspace,"findFiles",{configurable:true,value:async()=>[...docs.values()].map(doc=>doc.uri)});
    context=setup(false,editorFor(docs.get(starts[0]!.file)!),[...docs.values()],undefined,undefined,activateProductionEntry);
    const host=activeVscodeMultiDocumentHost()!;
    const states=new Map<SourceFile,Awaited<ReturnType<typeof waitForRegisteredSourceDiagnostics>>>();
    for(const [file,doc] of docs)states.set(file,await waitForRegisteredSourceDiagnostics(host,doc));
    if(requiredDiagnostic){
      const state=states.get(requiredDiagnostic.file)!;
      const diagnostics=state.owner==="multi-document"?state.snapshot.diagnostics:
        mocks.diagnosticCollections.flatMap(collection=>collection.entries.get(docs.get(requiredDiagnostic.file)!.uri.toString())??[]);
      expect(diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({code:requiredDiagnostic.code})]));
    }
    const provider=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    const definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider;
    const references=mocks.referenceRegistrations[0]!.provider as vscode.ReferenceProvider;
    const byUri=new Map([...docs.entries()].map(([file,doc])=>[doc.uri.toString(),{file,doc}]));
    for(const start of starts){
      const doc=docs.get(start.file)!;
      const native=doc as unknown as vscode.TextDocument;
      const pos=doc.positionAt(start.from+1) as unknown as vscode.Position;
      if(staleSaved||expectRefusal){
        let refused=false;
        try{const edit=await provider.provideRenameEdits(native,pos,"Values",undefined as never);refused=edit===undefined||edit===null;}catch{refused=true;}
        expect(refused).toBe(true);
        for(const [file,current] of docs)expect(current.getText()).toBe(texts[file]);
        continue;
      }
      const prepared=await provider.prepareRename!(native,pos,undefined as never);
      expect(prepared).toMatchObject({placeholder:"xs",range:{start:doc.positionAt(start.from),end:doc.positionAt(start.to)}});
      const decl=expected[0]!;
      if(start.file!==decl.file||start.from!==decl.from){
        const links=await definitions.provideDefinition(native,pos,undefined as never) as vscode.DefinitionLink[]|undefined;
        expect(links).toHaveLength(1);
        const owner=docs.get(decl.file)!;
        expect(links![0]!.targetUri.toString()).toBe(owner.uri.toString());
        expect(links![0]!.targetSelectionRange).toEqual({start:owner.positionAt(decl.from),end:owner.positionAt(decl.to)});
      }
      const format=(r:{uri:vscode.Uri;range:vscode.Range},text:string)=>{
        const owner=byUri.get(r.uri.toString());if(!owner)throw Error("Unknown occurrence document");
        return {file:owner.file,from:owner.doc.offsetAt(r.range.start),to:owner.doc.offsetAt(r.range.end),text};
      };
      const found=await references.provideReferences(native,pos,{includeDeclaration:true},undefined as never);
      expect(sorted((found??[]).map(row=>format(row,"Values")))).toEqual(sorted([...expected]));
      const readers=await references.provideReferences(native,pos,{includeDeclaration:false},undefined as never);
      expect(sorted((readers??[]).map(row=>format(row,"Values")))).toEqual(sorted(expected.filter(row=>row.file!==decl.file||row.from!==decl.from||row.to!==decl.to)));
      const result=await provider.provideRenameEdits(native,pos,"Values",undefined as never) as unknown as {replacements:RawEdit[]};
      expect(sorted(result.replacements.map(row=>format(row,row.replacement)))).toEqual(sorted([...expected]));
      let refused=false;
      try{const invalid=await provider.provideRenameEdits(native,pos,collision,undefined as never);refused=invalid===undefined||invalid===null;}catch{refused=true;}
      expect(refused).toBe(true);
      for(const [file,current] of docs)expect(current.getText()).toBe(texts[file]);
    }
  } finally {
    context?.subscriptions.forEach(item=>item.dispose());
    if(previousFindFiles) Object.defineProperty(vscode.workspace,"findFiles",previousFindFiles);
    else Reflect.deleteProperty(vscode.workspace,"findFiles");
    await rm(directory,{recursive:true,force:true});
  }
};

for(const variant of ["same","saved","array","dynamic","nested","direct","alias","shadow","private"]){
 it("#3203 public Record field ownership "+variant,async()=>{
 const inner=variant==="nested";
 const lib=["nui 1",...(inner?["export record Inner(xs:number,other:number=5)","export record Pack(nested:Inner)"]:[(variant==="private"?"record Pack(xs:":"export record Pack(xs:")+ ((variant==="array"||variant==="dynamic")?"number[]":"number")+",other:number=5)"]), "export module Factory(){","const Single:Pack=Pack("+(inner?"nested:Inner(xs:7)":(variant==="array"||variant==="dynamic")?"xs:[7,8]":"xs:7")+")","export {Public:Single}","}"].join("\n");
 const field=inner?"nested.xs":variant==="dynamic"?"xs[I]":variant==="array"?"xs[1]":"xs";
 const root=[...(variant==="same"?[lib]:["nui 1",'import "./lib.nui" as lib']),...(variant==="alias"?['import "./lib.nui" as other']:[]),...(variant==="shadow"?["record Pack(xs:number,other:number=5)","const Local:Pack=Pack(xs:4)","point Unrelated=coordinate(x:Local.xs,y:0)"]:[]),
 ...(variant==="direct"||variant==="alias"?["const Direct:lib::Pack="+(variant==="alias"?"other":"lib")+"::Pack(xs:9)","point DirectMarker=coordinate(x:Direct.xs,y:0)"]:[]),
 ...(variant==="dynamic"?["const I:number=1"]:[]),"instance A="+(variant==="same"?"":"lib::")+"Factory()","point Marker=coordinate(x:A.Public."+field+",y:0)"].join("\n");
 const owner=variant==="same"?"root.nui":"lib.nui";
 const txt=variant==="same"?root:lib;
 const edits=[occurrence(owner,txt,inner?"Inner(xs:number":"record Pack(xs:","xs","Values"),occurrence(owner,txt,inner?"Inner(xs:7":(variant==="array"||variant==="dynamic")?"Pack(xs:[7":"Pack(xs:7","xs","Values"),occurrence("root.nui",root,"Public."+field,"xs","Values")];

 if(variant==="direct"||variant==="alias") edits.push(occurrence("root.nui",root,"::Pack(xs:9","xs","Values"),occurrence("root.nui",root,"Direct.xs","xs","Values"));

 // With #3195, the public singleton's dynamic field index is a
 // valid typed reference and must participate in the same atomic rename.
 await rename({"root.nui":root,"lib.nui":variant==="same"?"nui 1":lib},edits,edits);
 if(variant==="shadow"){const local=[occurrence("root.nui",root,"record Pack(xs:number","xs","Values"),occurrence("root.nui",root,"Pack(xs:4","xs","Values"),occurrence("root.nui",root,"Local.xs","xs","Values")];await rename({"root.nui":root,"lib.nui":lib},local,local);}
 },30000);
}

it("#3203 public Record field via transitive facade", async()=>{
 const lib="nui 1\nexport record Pack(xs:number,other:number=5)";
 const facade='nui 1\nimport "./lib.nui" as lib\nexport lib::Pack\nexport module Factory(){\nconst P:lib::Pack=lib::Pack(xs:7)\nexport {Public:P}\n}';
 const root='nui 1\nimport "./facade.nui" as fac\nimport "./lib.nui" as lib\nconst Direct:lib::Pack=fac::Pack(xs:5)\ninstance A=fac::Factory()\ninstance B=fac::Factory()\npoint First=coordinate(x:A.Public.xs,y:0)\npoint Second=coordinate(x:B.Public.xs,y:Direct.xs)';
 const edits=[occurrence("lib.nui",lib,"record Pack(xs","xs","Values"),occurrence("facade.nui",facade,"lib::Pack(xs:7","xs","Values"),occurrence("root.nui",root,"fac::Pack(xs:5","xs","Values"),occurrence("root.nui",root,"A.Public.xs","xs","Values"),occurrence("root.nui",root,"B.Public.xs","xs","Values"),occurrence("root.nui",root,"Direct.xs","xs","Values")];

 await rename({"root.nui":root,"lib.nui":lib,"facade.nui":facade},edits,edits);
},30000);

it("#3203 rejects a stale saved dependency rather than partially renaming a dirty nominal field",async()=>{
 const saved=["nui 1","export record Pack(xs:number,other:number=5)","export module Factory(){","const Single:Pack=Pack(xs:7)","export {Public:Single}","}"].join("\n");
 const dirty=saved.replace("xs:number","old:number").replace("xs:7","old:7");
 const root=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Factory()","point Marker=coordinate(x:A.Public.xs,y:0)"].join("\n");
 const starts=[occurrence("lib.nui",dirty,"record Pack(old:","old","Values"),occurrence("root.nui",root,"Public.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":dirty},starts,[],"other",{"lib.nui":saved});
},30000);

it("#3203 refuses partial rename when a reverse consumer cannot be analyzed",async()=>{
 const lib=["nui 1","export record Pack(xs:number,other:number=5)","export module Factory(){","const Single:Pack=Pack(xs:7)","export {Public:Single}","}"].join("\n");
 const root=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Factory()","point Marker=coordinate(x:A.Public.xs,y:0)"].join("\n");
 const broken=["nui 1",'import "./lib.nui" as lib',"instance B=lib::Factory()","point Marker=coordinate(x:B.Public.xs + <?>,y:0)"].join("\n");
 const starts=[occurrence("lib.nui",lib,"record Pack(xs:","xs","Values"),occurrence("root.nui",root,"Public.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib,"facade.nui":broken},starts,[],"other",undefined,true);
},30000);

it("#3203 public computed Record field retains defining declaration identity",async()=>{
 const lib=["nui 1","export record Pack(raw:number,other:number=5){const xs:number=self.raw+1}","export module Factory(){","const Single:Pack=Pack(raw:7)","export {Public:Single}","}"].join("\n");
 const root=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Factory()","point Marker=coordinate(x:A.Public.xs,y:0)"].join("\n");
 const edits=[occurrence("lib.nui",lib,"const xs:number","xs","Values"),occurrence("root.nui",root,"Public.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits);
},30000);

it("#3203 directly imported Record field without any Module",async()=>{
 const lib="nui 1\nexport record Pack(xs:number,other:number=5)";
 const root=["nui 1",'import "./lib.nui" as lib',"const P:lib::Pack=lib::Pack(xs:7)","point Marker=coordinate(x:P.xs,y:0)"].join("\n");
 const edits=[occurrence("lib.nui",lib,"record Pack(xs:","xs","Values"),occurrence("root.nui",root,"::Pack(xs:7","xs","Values"),occurrence("root.nui",root,"P.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits);
},30000);

it("#3203 nominal field exposed transitively by a public Record array",async()=>{
 const lib=["nui 1","record Pack(xs:number[],other:number=5)","export module Factory(){","const Items:Pack[]=[Pack(xs:[7,8]),Pack(xs:[9,10])]","export {Items}","}"].join("\n");
 const root=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Factory()","const I:number=1","const J:number=0","point Marker=coordinate(x:A.Items[I].xs[J],y:A.Items[0].xs[1])"].join("\n");
 const edits=[occurrence("lib.nui",lib,"record Pack(xs:","xs","Values"),occurrence("lib.nui",lib,"Pack(xs:[7","xs","Values"),occurrence("lib.nui",lib,"Pack(xs:[9","xs","Values"),occurrence("root.nui",root,"Items[I].xs[J]","xs","Values"),occurrence("root.nui",root,"Items[0].xs[1]","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits);
},30000);

for(const scope of ["savedModule","localModule","importedRecord"] as const)it(`#3203 optional field ${scope}`,async()=>{
 const lib=scope==="importedRecord"?'nui 1\nexport record Pack(xs:number,other:number=5)':
 'nui 1\nrecord Pack(xs:number,other:number=5)\nexport module Factory(){\nconst P:Pack?=Pack(xs:7)\nexport {Public:P}\n}';
 const root=scope==="localModule"?lib+'\ninstance A=Factory()\npoint Marker=coordinate(x:A.Public?.xs ?? 0,y:0)':
 scope==="importedRecord"?'nui 1\nimport "./lib.nui" as lib\nconst V:lib::Pack?=lib::Pack(xs:7)\npoint Marker=coordinate(x:V?.xs ?? 0,y:0)':
 'nui 1\nimport "./lib.nui" as lib\ninstance A=lib::Factory()\npoint Marker=coordinate(x:A.Public?.xs ?? 0,y:0)';
 const owner=scope==="localModule"?"root.nui":"lib.nui";
 const ctor=scope==="savedModule"?"lib.nui":"root.nui";
 const edits=[occurrence(owner,owner==="root.nui"?root:lib,"Pack(xs:number","xs","Values"),occurrence(ctor,ctor==="root.nui"?root:lib,"Pack(xs:7","xs","Values"),occurrence("root.nui",root,scope==="importedRecord"?"V?.xs":"Public?.xs","xs","Values")];
 const texts=scope==="localModule"?{"root.nui":root}:{"root.nui":root,"lib.nui":lib};
 // #3195 connects direct drawing expressions to the existing optional
 // Record scalar owner; these valid Source usages now share one exact rename.
 await rename(texts,edits,edits);
},30000);

it("#3203 dynamic indexed field of a directly imported Record retains exact nominal owner",async()=>{
 const lib="nui 1\nexport record Pack(xs:number[],other:number=5)";
 const root=["nui 1",'import "./lib.nui" as lib',"const P:lib::Pack=lib::Pack(xs:[7,8])","const I:number=1",
   "point Marker=coordinate(x:P.xs[I],y:P.xs[0])"].join("\n");
 const edits=[occurrence("lib.nui",lib,"record Pack(xs:","xs","Values"),occurrence("root.nui",root,"Pack(xs:[7","xs","Values"),
   occurrence("root.nui",root,"P.xs[I]","xs","Values"),occurrence("root.nui",root,"P.xs[0]","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits);
},30000);

it("#3203 same-named saved Records with different field ordinals are independent",async()=>{
 const lib="nui 1\nexport record Pack(xs:number,other:number=5)";
 const facade="nui 1\nexport record Pack(other:number=5,xs:number=7)";
 const root=["nui 1",'import "./lib.nui" as left','import "./facade.nui" as right',
   "const A:left::Pack=left::Pack(xs:11)","const B:right::Pack=right::Pack(xs:22)",
   "point Marker=coordinate(x:A.xs,y:B.xs)"].join("\n");
 const texts={"root.nui":root,"lib.nui":lib,"facade.nui":facade};
 const left=[occurrence("lib.nui",lib,"Pack(xs:","xs","Values"),occurrence("root.nui",root,"left::Pack(xs:11","xs","Values"),occurrence("root.nui",root,"A.xs","xs","Values")];
 const right=[occurrence("facade.nui",facade,",xs:number","xs","Values"),occurrence("root.nui",root,"right::Pack(xs:22","xs","Values"),occurrence("root.nui",root,"B.xs","xs","Values")];
 await rename(texts,left,left);
 await rename(texts,right,right);
},30000);

it("#3203 disjoint reverse consumers both participate in exact rename",async()=>{
 const lib="nui 1\nrecord Pack(xs:number,other:number=5)\nexport module Factory(){\nconst P:Pack=Pack(xs:7)\nexport {Public:P}\n}";
 const root='nui 1\nimport "./lib.nui" as lib\ninstance A=lib::Factory()\npoint First=coordinate(x:A.Public.xs,y:0)';
 const facade='nui 1\nimport "./lib.nui" as different\ninstance B=different::Factory()\npoint Second=coordinate(x:B.Public.xs,y:0)';
 const edits=[occurrence("lib.nui",lib,"Pack(xs:number","xs","Values"),occurrence("lib.nui",lib,"Pack(xs:7","xs","Values"),
   occurrence("root.nui",root,"Public.xs","xs","Values"),occurrence("facade.nui",facade,"Public.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib,"facade.nui":facade},edits,edits);
},30000);

it("#3203 nested nominal owner with same field name in both records",async()=>{
 const lib=["nui 1","record Inner(xs:number,other:number=5)","record Pack(xs:number,nested:Inner,other:number=5)",
   "export module Factory(){","const P:Pack=Pack(xs:3,nested:Inner(xs:7))","export {Public:P}","}"].join("\n");
 const root='nui 1\nimport "./lib.nui" as lib\ninstance A=lib::Factory()\npoint First=coordinate(x:A.Public.nested.xs,y:A.Public.xs)';
 const inner=[occurrence("lib.nui",lib,"Inner(xs:number","xs","Values"),occurrence("lib.nui",lib,"Inner(xs:7","xs","Values"),occurrence("root.nui",root,"nested.xs","xs","Values")];
 const outer=[occurrence("lib.nui",lib,"Pack(xs:number","xs","Values"),occurrence("lib.nui",lib,"Pack(xs:3","xs","Values"),occurrence("root.nui",root,"Public.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib},inner,inner);
 await rename({"root.nui":root,"lib.nui":lib},outer,outer);
},30000);

it("#3203 module parameter nominal field with no public return",async()=>{
 const lib=["nui 1","export record Pack(xs:number,other:number=5)",
   "export module Reader(P:Pack){","point Mark=coordinate(x:P.xs,y:0)","}"].join("\n");
 const root='nui 1\nimport "./lib.nui" as lib\nconst A:lib::Pack=lib::Pack(xs:7)\ninstance One=lib::Reader(P:A)\npoint Caller=coordinate(x:A.xs,y:0)';
 const edits=[occurrence("lib.nui",lib,"Pack(xs:number","xs","Values"),occurrence("lib.nui",lib,"P.xs","xs","Values"),
   occurrence("root.nui",root,"Pack(xs:7","xs","Values"),occurrence("root.nui",root,"A.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits);
},30000);

it("#3203 identical saved type text and same ordinal remain distinct",async()=>{
 const lib="nui 1\nexport record Pack(xs:number,other:number=5)";
 const facade=lib;
 const root=["nui 1",'import "./lib.nui" as left','import "./facade.nui" as right',
   "const A:left::Pack=left::Pack(xs:11)","const B:right::Pack=right::Pack(xs:22)",
   "point Marker=coordinate(x:A.xs,y:B.xs)"].join("\n");
 const texts={"root.nui":root,"lib.nui":lib,"facade.nui":facade};
 const left=[occurrence("lib.nui",lib,"Pack(xs:number","xs","Values"),occurrence("root.nui",root,"left::Pack(xs:11","xs","Values"),occurrence("root.nui",root,"A.xs","xs","Values")];
 const right=[occurrence("facade.nui",facade,"Pack(xs:number","xs","Values"),occurrence("root.nui",root,"right::Pack(xs:22","xs","Values"),occurrence("root.nui",root,"B.xs","xs","Values")];
 await rename(texts,left,left);
 await rename(texts,right,right);
},30000);

for(const present of [true,false])for(const scope of ["local","saved"] as const)it(`#3203 rejected optional array ${scope} present=${present}`,async()=>{
 const lib=["nui 1","record Pack(xs:number[],other:number=5)","export module Factory(){",`const P:Pack?=${present?"Pack(xs:[7,8])":"none"}`,"export {Public:P}","}"].join("\n");
 const root=(scope==="local"?[lib,"instance A=Factory()"]:["nui 1",'import "./lib.nui" as lib',"instance A=lib::Factory()"]).concat(["point Marker=coordinate(x:A.Public?.xs[1] ?? 0,y:0)"]).join("\n");
 const owner=scope==="local"?"root.nui":"lib.nui";
 const edits=[occurrence(owner,scope==="local"?root:lib,"Pack(xs:number","xs","Values"),occurrence("root.nui",root,"Public?.xs","xs","Values")];
 await rename(scope==="local"?{"root.nui":root}:{"root.nui":root,"lib.nui":lib},edits,[],"other",undefined,true,{file:"root.nui",code:"numeric-binding-unresolved"});
},30000);

for(const present of [true,false])for(const sameOrdinal of [true,false])it(`#3205 optional Record field interpolation keeps exact saved nominal type present=${present} sameOrdinal=${sameOrdinal}`,async()=>{
 const lib="nui 1\nexport record Pack(xs:number,other:number=5)";
 const facade=sameOrdinal?lib:"nui 1\nexport record Pack(other:number=5,xs:number)";
 const root=["nui 1",'import "./lib.nui" as left','import "./facade.nui" as right',
  `const V:left::Pack?=${present?"left::Pack(xs:7)":"none"}`,"const W:right::Pack?=right::Pack(xs:23)",
  'text Marker=label(text:"${V?.xs ?? 0}",anchor:none,size:3)',
  "point Witness=coordinate(x:V?.xs ?? 1,y:0)",
  "const Number:number=V?.xs ?? 2",
  'text Independent=label(text:"${W?.xs ?? 0}",anchor:none,size:3)'].join("\n");
 const texts={"root.nui":root,"lib.nui":lib,"facade.nui":facade};
 const left=[occurrence("lib.nui",lib,"Pack(xs:number","xs","Values"),
   ...(present?[occurrence("root.nui",root,"left::Pack(xs:7","xs","Values")]:[]),
   occurrence("root.nui",root,"V?.xs ?? 0","xs","Values"),
   occurrence("root.nui",root,"V?.xs ?? 1","xs","Values"),
   occurrence("root.nui",root,"V?.xs ?? 2","xs","Values")];
 const right=[occurrence("facade.nui",facade,sameOrdinal?"Pack(xs:number":",xs:number","xs","Values"),
   occurrence("root.nui",root,"right::Pack(xs:23","xs","Values"),
   occurrence("root.nui",root,"W?.xs ?? 0","xs","Values")];
 await rename(texts,left,left);
 await rename(texts,right,right);
},30000);

for(const scope of ["local","saved"] as const)it(`#3205 text hole in ${scope} Module shares direct Record field Source authority`,async()=>{
 const lib=["nui 1","export record Pack(xs:number,other:number=5)","export module Reader(N:number){",
  "const V:Pack?=Pack(xs:N)",'text Marker=label(text:"${V?.xs ?? 0}",anchor:none,size:3)',
  "point Witness=coordinate(x:V?.xs ?? 1,y:N)","}"].join("\n");
 const facade="nui 1\nexport record Pack(other:number=5,xs:number)";
 const root=(scope==="saved"?["nui 1",'import "./lib.nui" as lib','import "./facade.nui" as right',
   "instance One=lib::Reader(N:7)","instance Two=lib::Reader(N:23)",
   "const Caller:lib::Pack?=lib::Pack(xs:9)"]:
   [lib,'import "./facade.nui" as right',"instance One=Reader(N:7)","instance Two=Reader(N:23)",
   "const Caller:Pack?=Pack(xs:9)"]).concat([
   'text CallerMarker=label(text:"${Caller?.xs ?? 0}",anchor:none,size:3)',
   "const W:right::Pack?=right::Pack(xs:33)",
   'text Independent=label(text:"${W?.xs ?? 0}",anchor:none,size:3)']).join("\n");
 const texts=scope==="saved"?{"root.nui":root,"lib.nui":lib,"facade.nui":facade}:{"root.nui":root,"facade.nui":facade};
 const owner=scope==="saved"?"lib.nui":"root.nui",ownerText=scope==="saved"?lib:root;
 const edits=[occurrence(owner,ownerText,"Pack(xs:number","xs","Values"),
   occurrence(owner,ownerText,"Pack(xs:N","xs","Values"),
   occurrence(owner,ownerText,"V?.xs ?? 0","xs","Values"),
   occurrence(owner,ownerText,"V?.xs ?? 1","xs","Values"),
   occurrence("root.nui",root,"Pack(xs:9","xs","Values"),
   occurrence("root.nui",root,"Caller?.xs ?? 0","xs","Values")];
 await rename(texts,edits,edits);
},30000);

it("#3205 standalone local optional interpolation has one field occurrence per authored token",async()=>{
 const root=["nui 1","record Pack(xs:number,other:number=5)","const V:Pack?=Pack(xs:7)",
  'text Marker=label(text:"${V?.xs ?? 0}",anchor:none,size:3)',"point Witness=coordinate(x:V?.xs ?? 1,y:0)"].join("\n");
 const edits=[occurrence("root.nui",root,"Pack(xs:number","xs","Values"),occurrence("root.nui",root,"Pack(xs:7","xs","Values"),
  occurrence("root.nui",root,"V?.xs ?? 0","xs","Values"),occurrence("root.nui",root,"V?.xs ?? 1","xs","Values")];
 await rename({"root.nui":root},edits,edits);
},30000);

for(const route of ["point","text"] as const)it(`#3344 invalid ordinary optional ${route} refuses rename without unrelated changes`,async()=>{
 const lib="nui 1\nexport record Pack(xs:number,other:number=5)";
 const facade=lib;
 const root=["nui 1",'import "./lib.nui" as left','import "./facade.nui" as right',
  "const V:left::Pack?=left::Pack(xs:7)","const W:right::Pack=right::Pack(xs:19)",
  route==="point"?"point Marker=coordinate(x:V.xs,y:0)":'text Marker=label(text:"${V.xs}",anchor:none,size:3)',
  "point Independent=coordinate(x:W.xs,y:0)"].join("\n");
 const edits=[occurrence("lib.nui",lib,"Pack(xs:number","xs","Values"),occurrence("root.nui",root,"V.xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib,"facade.nui":facade},edits,[],"other",undefined,true,
   {file:"root.nui",code:route==="point"?"numeric-binding-unresolved":"text-template-hole-invalid"});
},30000);
