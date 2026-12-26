import { expect,it } from "vitest";
import { queryDslCompletion,queryDslComputedRecordHoverTarget,queryDslDefinition,dslCompletionInsertionTextFor,compileDslDocument,parseDslSnapshot } from "@nuinuicad/nui-language";
import { createDslHoverQueryView } from "@nuinuicad/nui-language/workspace";
import { buildRecordImport } from "../../test/issue1439Support";

const root=["nui 1","record Seam(wide:number,allowance:number=5) {","const notch:number=self.wide+self.allowance","}","record Other(wide:number,allowance:number=5) {","const notch:number=self.wide*2","}","const first:Seam=Seam(wide:7)","const other:Other=Other(wide:9)","namespace Inside {","const alias:Seam=first","const placed:Seam=Seam(wide:8,allowance:4)","const result:number=alias.notch","const ordinary:number=alias.wide","}","const last:number=other.notch"].join("\n");
const compile=async(raw:string,graph:boolean)=>{
 const source={normalizedSource:raw,sourceRevision:1};
 const parsed=parseDslSnapshot(source,true,true);
 const compiled=graph?(await buildRecordImport(raw,{},undefined,true)).compiled:compileDslDocument(raw,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"3056:"+i])),sourceRevision:1,stagedRootScalarReferenceRoles:true});
 return {source,compiled,semantic:{sourceRevision:1,compiled}};
};
const query=(state:Awaited<ReturnType<typeof compile>>,prefix:string)=>{
 const position=state.source.normalizedSource.indexOf(prefix)+prefix.length;
 return queryDslCompletion({...state,position,stagedAuthoredReferenceRoles:true});
};
const labels=(q:ReturnType<typeof query>)=>q?.candidates.map(c=>c.label)??[];
it.each([false,true])("#3056 same canonical Record type, constructor, fields, and Hover (saved graph=%s)",async graph=>{
 const state=await compile(root,graph);expect(state.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const type=query(state,"const alias:Sea");expect(labels(type)).toContain("Seam");
 const definition=state.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(1);
 expect(type?.candidates.find(row=>row.label==="Seam")?.identity).toBe(definition?.statementId);
 const whole=query(state,"const alias:Seam=");expect(labels(whole)).toContain("first");expect(labels(whole)).not.toContain("other");
 expect(labels(query(state,"const placed:Seam=Seam(wide:8,"))).toEqual(["allowance"]);
 expect(labels(query(state,"alias."))).toEqual(expect.arrayContaining(["wide","allowance","notch"]));
 expect(labels(query(state,"self."))).toEqual(expect.arrayContaining(["wide","allowance","notch"]));
 const at=root.indexOf("alias.notch")+6,field=root.indexOf("notch:number");
 expect(queryDslDefinition({...state,position:at+1})?.declarationRange).toEqual({from:field,to:field+5});
 const hovered=queryDslComputedRecordHoverTarget({...state,position:at+1});
 expect(hovered).toMatchObject({range:{from:at,to:at+5},markdown:expect.stringContaining("Seam.notch: number")});
 expect(createDslHoverQueryView(state.source,state.compiled,state.semantic)?.computedRecord(at+1)).toEqual(hovered);
 expect(queryDslComputedRecordHoverTarget({...state,position:root.indexOf("alias.wide")+7})).toBeNull();
 const otherAt=root.lastIndexOf("other.notch")+6;
 expect(queryDslComputedRecordHoverTarget({...state,position:otherAt+1})?.markdown).toContain("Other.notch: number");
});

it.each([false,true])("#3056 completion applies exact Record field while preserving surrounding text (graph=%s)",async graph=>{
 const raw=root.replace("alias.notch","alias.no // keep this line"),state=await compile(raw,graph);
 const result=query(state,"alias.no");const chosen=result?.candidates.find(row=>row.label==="notch");expect(chosen).toBeDefined();
 const replacement=result!.replacementRange,insertion=dslCompletionInsertionTextFor(chosen!,result!.category,replacement,raw);
 const changed=raw.slice(0,replacement.from)+insertion+raw.slice(replacement.to);
 expect(changed).toBe(raw.replace("alias.no // keep","alias.notch // keep"));
 const after=await compile(changed,graph),at=changed.indexOf("alias.notch")+6;
 expect(after.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const definition=after.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(1);
 const field=definition?.computedFields?.find(row=>row.name==="notch");
 expect(field).toBeDefined();
 // In a newly compiled saved graph the nominal ID is freshly assigned, so
 // compare within each exact snapshot rather than across unrelated graphs.
 const priorDefinition=state.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(1);
 expect(chosen?.identity).toBe(`${priorDefinition!.statementId}:${field!.fieldIndex}`);
 expect(queryDslComputedRecordHoverTarget({...after,position:at+1})).toMatchObject({range:{from:at,to:at+5},markdown:expect.stringContaining("Read-only")});
 const stale={sourceRevision:2,normalizedSource:changed};
 expect(queryDslComputedRecordHoverTarget({...after,source:stale,position:at+1})).toBeNull();
 expect(queryDslComputedRecordHoverTarget({...after,source:{...after.source,normalizedSource:changed.replace("alias.notch","alias.wide ")},position:at+1})).toBeNull();
});

it("#3056 two saved nominal records with the same name keep exact field owner and read-only kind",async()=>{
 const libA=["nui 1","export record Seam(wide:number,allowance:number=5) {","const notch:number=self.wide+self.allowance","}","export module Read(s:Seam) {","const out:Seam=s","export {out}","}"].join("\n");
 const libB=["nui 1","export record Seam(wide:number,notch:number)","export module Read(s:Seam) {","const out:Seam=s","export {out}","}"].join("\n");
 const raw=["nui 1",'import "./left.nui" as left','import "./right.nui" as right',"const A:left::Seam=left::Seam(wide:3)","const B:right::Seam=right::Seam(wide:7,notch:9)","instance I=left::Read(s:A)","instance J=right::Read(s:B)","const a:number=A.notch","const b:number=B.notch","const i:number=I.out.notch","const j:number=J.out.notch"].join("\n");
 const built=await buildRecordImport(raw,{"left.nui":libA,"right.nui":libB},undefined,true);expect(built.errors).toEqual([]);
 const state={source:{normalizedSource:raw,sourceRevision:1},semantic:{sourceRevision:1,compiled:built.compiled},compiled:built.compiled};
 for(const [receiver,computed] of [["A",true],["B",false],["I.out",true],["J.out",false]] as const){
  const position=raw.indexOf(receiver+".notch")+receiver.length+1;
  const result=queryDslCompletion({...state,position,stagedAuthoredReferenceRoles:true});
  expect(labels(result),receiver+JSON.stringify(result)).toContain("notch");
  const hover=queryDslComputedRecordHoverTarget({...state,position:position+1});
  if(computed)expect(hover,receiver).toMatchObject({range:{from:position,to:position+5},markdown:expect.stringContaining("Seam.notch: number")});
  else expect(hover,receiver).toBeNull();
 }
 const a=query(state,"A."),b=query(state,"B.");
 expect(a?.candidates.find(c=>c.label==="notch")?.identity).not.toEqual(b?.candidates.find(c=>c.label==="notch")?.identity);
});

it("#3056 all authored Record field roles are classified in constructor, member and computed Hover",async()=>{
 const raw=["nui 1","record Seam(wide:number,allowance:number=5) {","const notch:number=self.wide+self.allowance","}","const Seed:Seam=Seam(wide:3)","module Read(s:Seam) {","const V:Seam=s","const N:number=V.notch","export {N}","}","instance A=Read(s:Seam(wide:2,allowance:3))","const B:Seam=Seam(wide:7,allowance:9)","const X:number=B.notch"].join("\n");
 const state=await compile(raw,true);expect(state.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const def=state.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(1);
 if(!def)throw new Error("Expected Record definition");
 const roles=[...def.fields.map(f=>({name:f.name,role:f.defaultInitializer?"default":"required"})),...(def.computedFields??[]).map(f=>({name:f.name,role:"computed"}))];
 expect(roles).toEqual([{name:"wide",role:"required"},{name:"allowance",role:"default"},{name:"notch",role:"computed"}]);
 type FieldPosition="constructor"|"Module constructor"|"member"|"Module member"|"self";
 const cases={
  constructor:{prefix:"const B:Seam=Seam(wide:7,",labels:["allowance"]},
  "Module constructor":{prefix:"instance A=Read(s:Seam(wide:2,",labels:["allowance"]},
  member:{prefix:"B.",labels:["wide","allowance","notch"]},
  "Module member":{prefix:"V.",labels:["wide","allowance","notch"]},
  self:{prefix:"self.",labels:["wide","allowance","notch"]}
 } as const satisfies Record<FieldPosition,{prefix:string;labels:readonly string[]}>;
 const verified=new Set<string>();
 for(const [kind,row] of Object.entries(cases)){const result=query(state,row.prefix);expect(labels(result).sort(),kind+JSON.stringify(result)).toEqual([...row.labels].sort());verified.add(kind);}
 expect([...verified].sort()).toEqual(["Module constructor","Module member","constructor","member","self"].sort());
 for(const slot of roles){
  const at=slot.name==="notch"?raw.indexOf("B.notch")+2:raw.indexOf("self."+slot.name)+5;
  const hover=queryDslComputedRecordHoverTarget({...state,position:at+1});
  if(slot.role==="computed")expect(hover?.markdown).toContain("Read-only");else expect(hover).toBeNull();
 }
});

it("#3056 namespace-qualified record receiver uses its exact field owner rather than a same-name root value",async()=>{
 const raw=root+"\nconst alias:Other=other\nconst Qualified:number=Inside::alias.notch";
 const state=await compile(raw,true);expect(state.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const at=raw.indexOf("Inside::alias.notch")+"Inside::alias.".length;
 const result=queryDslCompletion({...state,position:at+1,stagedAuthoredReferenceRoles:true});
 expect(labels(result),JSON.stringify(result)).toContain("notch");
 const seam=state.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(1);
 expect(result?.candidates.find(row=>row.label==="notch")?.identity).toBe(`${seam!.statementId}:${seam!.computedFields![0]!.fieldIndex}`);
 expect(queryDslComputedRecordHoverTarget({...state,position:at+1})?.markdown).toContain("Seam.notch: number");
});

it("#3056 saved Module Record constructor inserts proven import-qualified nominal name and labels",async()=>{
 const lib=["nui 1","export record Seam(wide:number,allowance:number=5) {","const notch:number=self.wide+self.allowance","}","export module Read(s:Seam) {","const out:Seam=s","export {out}","}"].join("\n");
 const other=lib.replace("self.wide+self.allowance","self.wide*2");
 const head=["nui 1",'import "./left.nui" as left','import "./right.nui" as right',"record Seam(wide:number,allowance:number=5)","const A:left::Seam=left::Seam(wide:3)","const B:right::Seam=right::Seam(wide:4)"].join("\n");
 const raw=head+"\ninstance I=left::Read(s:A)\ninstance J=right::Read(s:B)";
 const before=await buildRecordImport(raw,{"left.nui":lib,"right.nui":other},undefined,true);expect(before.errors).toEqual([]);
 const state={source:{normalizedSource:raw,sourceRevision:1},semantic:{sourceRevision:1,compiled:before.compiled},compiled:before.compiled};
 for(const [alias,value] of [["left","A"],["right","B"]] as const){
  const position=raw.indexOf(`${alias}::Read(s:`)+`${alias}::Read(s:`.length;
  const result=queryDslCompletion({...state,position,stagedAuthoredReferenceRoles:true});
  const ctor=result?.candidates.find(row=>row.kind==="recordConstructor");expect(ctor?.label).toBe(`${alias}::Seam`);
  expect(result?.candidates.filter(row=>row.kind==="record").map(row=>row.label)).toContain(value);
  expect(result?.candidates.filter(row=>row.kind==="recordConstructor").map(row=>row.label)).not.toContain("Seam");
 }
 const edited=head+"\ninstance I=left::Read(s:left::Seam(wide:3, allowance:4))";
 const built=await buildRecordImport(edited,{"left.nui":lib,"right.nui":other},undefined,true);expect(built.errors).toEqual([]);
 const changed={source:{normalizedSource:edited,sourceRevision:1},semantic:{sourceRevision:1,compiled:built.compiled},compiled:built.compiled};
 const pos=edited.lastIndexOf("wide:3, ")+8;
 const labelsResult=queryDslCompletion({...changed,position:pos,stagedAuthoredReferenceRoles:true});
 expect(labels(labelsResult),JSON.stringify(labelsResult)).toEqual(["allowance"]);
 expect(labelsResult?.candidates[0]?.kind).toBe("argumentName");
});

it("#3056 rooted record value selects shadowed outer nominal value, excludes own declaration",async()=>{
 const raw=["nui 1","record Seam(wide:number)","record Other(wide:number)","const Same:Seam=Seam(wide:9)","const Root:Seam=Seam(wide:8)","namespace Inside {","const Same:Other=Other(wide:1)","const A:Seam=::Sa","}"].join("\n");
 const state=await compile(raw,false),result=query(state,"::Sa");const choice=result?.candidates.find(row=>row.label==="::Same"||row.sourceText==="::Same");
 expect(choice,JSON.stringify(result)).toBeDefined();expect(labels(result)).not.toContain("::Inside::Same");expect(labels(result)).not.toContain("::Inside::A");
 const insertion=dslCompletionInsertionTextFor(choice!,result!.category,result!.replacementRange,raw),edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
 expect(edited).toBe(raw.replace("::Sa","::Same"));const after=await compile(edited,false),from=edited.lastIndexOf("::Same")+2,definition=edited.indexOf("const Same")+6;
 expect(after.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 expect(queryDslDefinition({...after,position:from+1})?.declarationRange).toEqual({from:definition,to:definition+4});
});

it.each([false,true])("#3056 Module argument uses the same rooted nominal Record owner (saved graph=%s)",async graph=>{
 const raw=["nui 1","record Seam(wide:number)","record Other(wide:number)","module Read(s:Seam) {","const N:number=s.wide","export {N}","}","const Same:Seam=Seam(wide:9)","const Root:Seam=Seam(wide:8)","namespace Inside {","const Same:Other=Other(wide:1)","instance I=Read(s: ::Same)","}"].join("\n");
 const state=await compile(raw,graph);expect(state.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const result=query(state,"s: ::Sa");const choice=result?.candidates.find(row=>row.label==="::Same"||row.sourceText==="::Same");
 expect(choice,JSON.stringify(result)).toBeDefined();expect(labels(result)).not.toContain("::Inside::Same");expect(result?.candidates.filter(row=>row.kind==="recordConstructor")).toEqual([]);
 const insertion=dslCompletionInsertionTextFor(choice!,result!.category,result!.replacementRange,raw),edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
 expect(edited).toEqual(raw);
 const target=raw.lastIndexOf("::Same")+2,decl=raw.indexOf("const Same")+6;
 expect(queryDslDefinition({...state,position:target+1})?.declarationRange).toEqual({from:decl,to:decl+4});
});

it.each([false,true])("#3056 filters supplied constructor labels on both sides (saved graph=%s)",async graph=>{
 const raw=["nui 1","record Seam(wide:number,extra:number)","module Read(s:Seam) {","const N:number=s.wide","export {N}","}","instance I=Read(s:Seam(wide:1,extra:2))","const B:Seam=Seam(wide:1,extra:2)"].join("\n");
 const state=await compile(raw,graph);expect(state.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 for(const marker of ["instance I=Read(s:Seam(","const B:Seam=Seam("]){const result=query(state,marker);expect(labels(result),JSON.stringify(result)).toEqual(["wide"]);}
});

it.each([false,true])("#3056 typed Record initializers share exact slot and nominal proof in root/Module (graph=%s)",async graph=>{
 const raw=["nui 1","record Seam(wide:number,extra:number)","record Other(different:number)","const B:Seam=Seam(wide:1,extra:2)","module Read() {","const V:Seam=Seam(wide:1,extra:2)","export {V}","}","instance I=Read()"].join("\n");
 const valid=await compile(raw,graph);expect(valid.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 for(const name of ["B","V"]){const marker=`const ${name}:Seam=Seam(`;const result=query(valid,marker);expect(labels(result),JSON.stringify(result)).toEqual(["wide"]);
  const field=query(valid,marker+"wide:");expect(field?.candidates.filter(c=>c.kind==="recordConstructor"||c.kind==="record")??[]).toEqual([]);
  const wrong=raw.replace(marker+"wide:1,extra:2)",`const ${name}:Seam=Other(different:1)`),invalid=await compile(wrong,graph);const candidate=query(invalid,`const ${name}:Seam=Other(`);expect(candidate?.candidates.filter(c=>c.kind==="argumentName")??[]).toEqual([]);
 }
});

it.each([false,true])("#3056 constructor field label insertion preserves value, punctuation and owner (graph=%s)",async graph=>{
 const raw=["nui 1","record Seam(wide:number,extra:number)","module Read(s:Seam) {","const V:Seam=Seam(wide:1,extra:2)","export {V}","}","const B:Seam=Seam(wide:1,extra:2)","instance I=Read(s:Seam(wide:1,extra:2))"].join("\n");const current=await compile(raw,graph);
 for(const marker of ["const B:Seam=Seam(wi","const V:Seam=Seam(wi","instance I=Read(s:Seam(wi"]){
  const result=query(current,marker);const candidate=result?.candidates.find(c=>c.label==="wide");expect(candidate,JSON.stringify(result)).toBeDefined();const range=result!.replacementRange;expect(raw.slice(range.from,range.to)).toBe("wide");
  const edited=raw.slice(0,range.from)+dslCompletionInsertionTextFor(candidate!,result!.category,range,raw)+raw.slice(range.to);expect(edited).toBe(raw);
 }
 const own=query(current,"const V:Seam=");expect(own?.candidates.filter(c=>c.kind==="record").map(c=>c.label)??[]).not.toContain("V");
});
it.each([false,true])("#3056 whole and whitespace-adjacent label replacement never duplicates source (graph=%s)",async graph=>{
 const raw=["nui 1","record Seam(wide:number,extra:number)","const Seed:Seam=Seam(wide:1, extra:2)","module Read(s:Seam) {","const V:Seam=Seam(wide:1, extra:2)","const Copy:Seam=s","export {V}","}","const B:Seam=Seam(wide:1, extra:2)","const X:Seam=Seed","instance I=Read(s:Seam(wide:1, extra:2))","instance J=Read(s:Seed)"].join("\n");const current=await compile(raw,graph);
 const insert=(marker:string,choice:string)=>{const result=query(current,marker);const candidate=result?.candidates.find(c=>c.label===choice);expect(candidate,marker+JSON.stringify(result)).toBeDefined();const range=result!.replacementRange;const edited=raw.slice(0,range.from)+dslCompletionInsertionTextFor(candidate!,result!.category,range,raw)+raw.slice(range.to);expect(edited,marker).toBe(raw);};
 for(const marker of ["const B:Seam=Seam(wide:1,","const V:Seam=Seam(wide:1,","instance I=Read(s:Seam(wide:1,"])insert(marker,"extra");
 for(const marker of ["const B:Seam=","const V:Seam=","instance I=Read(s:"])insert(marker,"Seam");
 for(const marker of ["const X:Seam=Se","instance J=Read(s:Se"])insert(marker,"Seed");
});

it.each([false,true])("#3056 Record whole refactor preserves leading whitespace before an existing operand (graph=%s)",async graph=>{
 const raw=["nui 1","record Seam(wide:number)","const Seed:Seam=Seam(wide:1)","module Read(s:Seam) {","const Seed:Seam=s","const V:Seam= Seed","export {V}","}","const B:Seam= Seed","instance I=Read(s: Seed)"].join("\n"),state=await compile(raw,graph);
 for(const marker of ["const B:Seam=","const V:Seam=","instance I=Read(s:"]){const result=query(state,marker),candidate=result?.candidates.find(row=>row.label==="Seed");expect(candidate,JSON.stringify(result)).toBeDefined();const range=result!.replacementRange;const edited=raw.slice(0,range.from)+dslCompletionInsertionTextFor(candidate!,result!.category,range,raw)+raw.slice(range.to);expect(edited).toBe(raw);}
});

it.each([false,true])("#3056 supplied Unicode constructor labels are excluded in all owners (graph=%s)",async graph=>{
 for(const args of ["幅:2,gap:3","gap:3,幅:2"]){
  const raw=["nui 1","record Fit(幅:number,gap:number=1)","module Read(input:Fit) {","const Local:Fit=Fit("+args+")","}","const Copy:Fit=Fit("+args+")","instance I=Read(input:Fit("+args+"))"].join("\n");
  const state=await compile(raw,graph);expect(state.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const heads=["const Local:Fit=Fit(","const Copy:Fit=Fit(","instance I=Read(input:Fit("];
  for(const head of heads)for(const name of ["幅","gap"]){
   const at=raw.indexOf(head)+head.length+args.indexOf(name),result=queryDslCompletion({...state,position:at,stagedAuthoredReferenceRoles:true});
   expect(labels(result),head+name).toEqual([name]);
   const chosen=result!.candidates[0]!,range=result!.replacementRange;
   expect(raw.slice(0,range.from)+dslCompletionInsertionTextFor(chosen,result!.category,range,raw)+raw.slice(range.to)).toBe(raw);
  }
 }
});
