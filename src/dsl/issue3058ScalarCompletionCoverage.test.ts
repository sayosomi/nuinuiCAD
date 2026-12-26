import { expect,it } from "vitest";
import { compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,dslCompletionInsertionTextFor } from "@nuinuicad/nui-language";
const state=(raw:string,revision=1)=>{
 const source={normalizedSource:raw,sourceRevision:revision},parsed=parseDslSnapshot(source,true,true);
 const compiled=compileDslDocument(raw,{preparsed:parsed,sourceRevision:revision,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"3058:"+i])),stagedRootScalarReferenceRoles:true});
 return {source,compiled,semantic:{compiled,sourceRevision:revision}};
};
const query=(raw:string,marker:string)=>{const current=state(raw),position=raw.lastIndexOf(marker)+marker.length;return queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});};
const bindingLabels=(result:ReturnType<typeof query>)=>result?.candidates.filter(c=>c.kind==="binding").map(c=>c.label)??[];
const head=["nui 1","const RootCount:number=2","const Same:number=9",'const Label:string="text"',"const Flag:boolean=true","const Side:choice(left,right)=@left","const Maybe:number?=none","point Origin=coordinate(x:0,y:0)"].join("\n");
it.each([false,true])("#3058 same name shadow selection, expected type, and self exclusion (Module=%s)",inModule=>{
 const root=inModule?head+"\nmodule Pattern(width:number) {\nconst RootCount:number=1\nconst Same:number=8":head;
 const raw=[root,"namespace Inside {",'const Same:string="inner"',"const Local:number=3","const Target:number=Local","}",...(inModule?["}","instance One=Pattern(width:4)"]:[])].join("\n");
 const result=query(raw,"const Target:number=");const labels=bindingLabels(result);
 expect(labels).toContain("Local");expect(labels).not.toContain("Same");expect(labels).not.toContain("Target");expect(labels).not.toContain("Flag");expect(labels).not.toContain("Origin");
 expect(labels.filter(label=>label==="Local")).toHaveLength(1);
 if(inModule){expect(labels).toContain("width");expect(labels).not.toContain("Label");}
 else expect(labels).toContain("RootCount");
});

it.each(["number","string","boolean","choice(left,right)"] as const)("#3058 existing scalar type context %s supplies only assignable values",type=>{
 const expected=type==="number"?"RootCount":type==="string"?"Label":type==="boolean"?"Flag":"Side";
 const raw=head+`\nconst Target:${type}=${expected}`;
 const result=query(raw,`const Target:${type}=`);expect(bindingLabels(result)).toContain(expected);
 expect(bindingLabels(result)).not.toContain("Target");
 for(const label of ["RootCount","Label","Flag","Side"])if(label!==expected)expect(bindingLabels(result)).not.toContain(label);
});

it("#3058 unsupported partial explicit-root scalar syntax does not substitute the nearest bare value",()=>{
 const raw=[head,"namespace Inside {","const Same:number=5","const Target:number=::Sa","}"].join("\n");
 expect(query(raw,"::Sa")?.candidates.filter(row=>row.kind==="binding")??[]).toEqual([]);
 const completed=state(raw.replace("::Sa","::Same")),at=completed.source.normalizedSource.lastIndexOf("::Same")+2,decl=raw.indexOf("const Same")+6;
 expect(completed.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 expect(queryDslDefinition({...completed,position:at+1})?.declarationRange).toEqual({from:decl,to:decl+4});
});

it("#3058 scalar candidate context matrix distinguishes operand, operator, labels, literal, condition and template",()=>{
 const fixtures={
  operand:{raw:head+"\nconst Target:number=RootCount",marker:"const Target:number=",allowed:["RootCount","Same"],excluded:["Target","Flag","Label","Side","Maybe"]},
  operator:{raw:head+"\nconst Target:number=RootCount ",marker:"RootCount ",allowed:[],excluded:["RootCount","Same","Flag"]},
  literalOnly:{raw:head+"\nconst Target:choice(left,right)=@le",marker:"@le",allowed:[],excluded:["Side","RootCount"]},
  condition:{raw:head+"\nif (Flag) {\npoint P=coordinate(x:0,y:0)\n}",marker:"if (",allowed:["Flag"],excluded:["RootCount","Label","Side"]},
  template:{raw:head+'\ntext T=label(text:"${RootCount}",anchor:none,size:2)',marker:'"${',allowed:["Label","RootCount","Same"],excluded:["Flag","Side","Maybe"]},
  optional:{raw:head+"\nconst Target:number?=RootCount",marker:"const Target:number?=",allowed:["RootCount","Same"],excluded:["Flag","Label","Side"]}
 } as const;
 const visited=new Set<string>();
 for(const [role,fixture] of Object.entries(fixtures)){
   const result=query(fixture.raw,fixture.marker),bindings=bindingLabels(result);
   for(const label of fixture.allowed)expect(bindings,role+JSON.stringify(result)).toContain(label);
   for(const label of fixture.excluded)expect(bindings,role+JSON.stringify(result)).not.toContain(label);
   expect(new Set(bindings).size,role).toBe(bindings.length);visited.add(role);
 }
 expect([...visited].sort()).toEqual(["condition","literalOnly","operand","operator","optional","template"].sort());
});

it("#3058 Module string iteration does not masquerade as number candidate",()=>{
 const raw=["nui 1","module Pattern() {",'const Items:string[]=["one"]',"for item in Items {","const Text:string=item","const N:number=3","}","}","instance One=Pattern()"].join("\n");
 const current=state(raw);expect(current.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const text=query(raw,"const Text:string="),numeric=query(raw,"const N:number=");
 expect(bindingLabels(text),JSON.stringify(text)).toContain("item");expect(bindingLabels(numeric),JSON.stringify(numeric)).not.toContain("item");
});

it("#3058 Module template's nested builtin operand filters by actual argument type",()=>{
 const raw=["nui 1","module Pattern(width:number) {",'const Label:string="text"',"const Flag:boolean=true",'text T=label(text:"${round(width)}",anchor:none,size:2)',"}","instance One=Pattern(width:4)"].join("\n");
 const result=query(raw,"${round(");const names=bindingLabels(result);
 expect(names,JSON.stringify(result)).toContain("width");expect(names).not.toContain("Label");expect(names).not.toContain("Flag");
});

it.each([false,true])("#3058 same-type shadow candidate resolves nearest authored declaration at five levels (Module=%s)",module=>{
 const prefix=[head,...(module?["module Pattern(width:number) {","const Same:number=2"]:[]),...Array.from({length:5},(_,i)=>`namespace N${i} {`),"const Same:number=5","const Target:number=Same",...Array.from({length:5},()=>"}"),...(module?["}","instance One=Pattern(width:1)"]:[])].join("\n");
 const current=state(prefix),pos=prefix.lastIndexOf("Same")+4,result=queryDslCompletion({...current,position:pos,stagedAuthoredReferenceRoles:true});
 const choices=result?.candidates.filter(row=>row.kind==="binding"&&row.label==="Same")??[];expect(choices).toHaveLength(1);
 const from=prefix.lastIndexOf("const Same")+6,ref=prefix.lastIndexOf("Same");
 expect(queryDslDefinition({...current,position:ref+1})?.declarationRange).toEqual({from,to:from+4});
 const insertion=dslCompletionInsertionTextFor(choices[0]!,result!.category,result!.replacementRange,prefix);
 expect(prefix.slice(0,result!.replacementRange.from)+insertion+prefix.slice(result!.replacementRange.to)).toEqual(prefix);
});

it("#3058 sibling condition bodies do not leak scalar candidates",()=>{
 const raw=[head,"if (Flag) {","const ThenOnly:number=1","const Read:number=ThenOnly","} else {","const ElseOnly:number=2","const Read:number=ElseOnly","}"].join("\n");
 for(const [name,other] of [["ThenOnly","ElseOnly"],["ElseOnly","ThenOnly"]]){
  const result=query(raw,`const Read:number=${name}`);expect(bindingLabels(result)).toContain(name);expect(bindingLabels(result)).not.toContain(other);expect(bindingLabels(result)).not.toContain("Read");
 }
});

it.each([false,true])("#3058 completion at mid-identifier preserves authored scalar operand and suffix (Module=%s)",mod=>{
 const raw=[head,...(mod?["module Pattern(width:number) {","const Local:number=3","const Result:number=Local","text T=label(text:\"${Local}\",anchor:none,size:2)","}","instance I=Pattern(width:4)"]:["const Result:number=RootCount","text T=label(text:\"${RootCount}\",anchor:none,size:2)"])].join("\n");
 const name=mod?"Local":"RootCount",current=state(raw);
 for(const from of [raw.indexOf("="+name,raw.indexOf("const Result"))+1,raw.indexOf("${"+name)+2]){
  const result=queryDslCompletion({...current,position:from+2,stagedAuthoredReferenceRoles:true});const choice=result?.candidates.find(row=>row.kind==="binding"&&row.label===name);expect(choice,JSON.stringify(result)).toBeDefined();const range=result!.replacementRange;
  expect(raw.slice(range.from,range.to),JSON.stringify(result)).toBe(name);
  expect(raw.slice(0,range.from)+dslCompletionInsertionTextFor(choice!,result!.category,range,raw)+raw.slice(range.to)).toBe(raw);
 }
});
