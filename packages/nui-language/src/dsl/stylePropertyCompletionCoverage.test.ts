import {expect,it} from "vitest";
import {modifierPropertySchema,type ModifierPropertyKey} from "./dslModifierAuthoring";
import {styleReadProperties} from "../model/drawingModifierInspection";
import {createNuiLanguageSession,compileDslDocument,parseDslSnapshot,dslCompletionInsertionTextFor} from "../index";
const expected={
 visible:{write:false,read:null,options:[]},
 width:{write:true,read:{kind:"number"},options:["0px","0.5px","1px","1.5px","2px"]},
 lineType:{write:true,read:{kind:"choice",options:["solid","dashed","dotted"]},options:["solid","dashed","dotted"]},
 color:{write:true,read:{kind:"string"},options:["foreground","muted","accent","info","warning","error"]},
 fill:{write:true,read:{kind:"optional",valueType:{kind:"string"}},options:["foreground","muted","accent","info","warning","error","none"]},
 fillOpacity:{write:true,read:{kind:"number"},options:["0","0.25","0.5","0.75","1"]},
 background:{write:true,read:null,options:["foreground","muted","accent","info","warning","error","none"]}
} as const satisfies Record<ModifierPropertyKey,{write:boolean;read:object|null;options:readonly string[]}>;
const keys=()=>[...new Set([...modifierPropertySchema.map(row=>row.key),...styleReadProperties().map(row=>row.name)])];
const omitted=(rows:Partial<typeof expected>)=>keys().filter(key=>!Object.hasOwn(rows,key));
const query=(marked:string)=>{const source=marked.replace("|",""),position=marked.indexOf("|");return createNuiLanguageSession(source,{stagedRootScalarReferenceRoles:true}).completion(position);};
it("#3061 independent write/read key classification matches real schemas and literal candidate sets",()=>{
 expect(omitted(expected)).toEqual([]);expect(Object.keys(expected).sort()).toEqual(keys().sort());
 for(const [key,rule] of Object.entries(expected)){
  expect(styleReadProperties().find(row=>row.name===key)?.type??null,key).toEqual(rule.read);
  if(rule.write){const rows=query(`nui 1\nstyle Ink {\n ${key}: |\n}`)?.candidates.map(c=>c.label);expect(rows,key).toEqual(rule.options);}
 }
 const keyRows=query("nui 1\nstyle Ink {\n |\n}")?.candidates.map(c=>c.label);expect(keyRows).toEqual(Object.entries(expected).filter(([,r])=>r.write).map(([key])=>key));
});
it("#3061 omitted schema key cannot pass classification",()=>{for(const key of Object.keys(expected) as ModifierPropertyKey[]){const reduced:Partial<typeof expected>={...expected};delete reduced[key];expect(omitted(reduced)).toEqual([key]);}});
it("#3061 active key replacement preserves colon and used keys on both sides",()=>{
 const raw="nui 1\nstyle Ink {\n color: accent,\n wi|dth: 2px,\n fill: none,\n}",result=query(raw);
 expect(result?.category).toBe("modifierProperty");expect(result?.candidates.map(c=>c.label)).toEqual(["width","lineType","fillOpacity","background"]);const from=raw.indexOf("wi|dth");expect(result?.replacementRange).toEqual({from,to:from+5});
});

const drawable=["nui 1","line Edge=segment(start:(0,0),end:(10,0))","module Maker() {","line Body=segment(start:(0,0),end:(10,0))","line Hidden=segment(start:(0,1),end:(10,1))","export {Public:Body}","}","instance Use=Maker()","for i in range(min:0,max:1,step:1) {","line Marks=segment(start:(0,i),end:(10,i))","}","const Alias:path=Edge"].join("\n");
it.each(["Edge","Use.Public","Marks[1]"])("#3061 read type filtering is uniform for %s",receiver=>{
 const lanes=[{type:"number",allowed:["width","fillOpacity"]},{type:"string",allowed:["color"]},{type:"string?",allowed:["color","fill"]},{type:"choice(solid,dashed,dotted)",allowed:["lineType"]}] as const;
 for(const lane of lanes){const result=query(drawable+`\nconst Result:${lane.type}=${receiver}#style#|`);const names=result?.candidates.map(c=>c.label)??[];expect(names.sort(),`${receiver} ${lane.type}`).toEqual([...lane.allowed].sort());expect(names).not.toContain("visible");expect(names).not.toContain("background");}
});
it.each(["Use.Hidden","Use.Unknown","Alias","Edge[1]"])("#3061 unresolved/ineligible geometry %s has no style fields",receiver=>{
 const result=query(drawable+`\nconst Result:number=${receiver}#style#|`);expect(result?.candidates.filter(c=>["width","fillOpacity","background","visible"].includes(c.label))??[]).toEqual([]);
});

it("#3061 literal consts and Module-specific optional paint candidates follow exact type and ownership",()=>{
 const rootPaint=["nui 1",'const Hex:string="#112233"','const Invalid:string="#abc"',"const Width:number=2","const Bad:number=-1","const Computed:number=1+1","style Ink {"," color: |Hex,","}"];const color=query(rootPaint.join("\n"));
 expect(color?.candidates.filter(c=>c.kind==="binding").map(c=>c.label)).toEqual(["Hex"]);
 const inside=["nui 1","module Pattern(Hue:string,Maybe:string?,Count:number) {",'const Local:string="#123456"',"const Computed:string?=Maybe","style Ink {"," fill: |Computed,","}","point Mark[Ink]=coordinate(x:0,y:0)","}",'instance Use=Pattern(Hue:"#112233",Maybe:none,Count:2)'];
 const fill=query(inside.join("\n"));expect(fill?.candidates.filter(c=>c.kind==="binding").map(c=>c.label).sort(),JSON.stringify(fill)).toEqual(["Computed","Hue","Local","Maybe"].sort());
 const colorInside=query(inside.join("\n").replace("fill: |Computed","color: |Hue"));expect(colorInside?.candidates.filter(c=>c.kind==="binding").map(c=>c.label).sort()).toEqual(["Hue","Local","Maybe"].sort());
 const background=query(inside.join("\n").replace("fill: |Computed","background: |Hue"));expect(background?.candidates.filter(c=>c.kind==="binding").map(c=>c.label).sort()).toEqual(["Hue","Local"].sort());
});

it("#3061 candidate insertion resolves each admitted Module paint against the same authored owner",()=>{
 const head=["nui 1",'const Hue:string="#999999"',"module Pattern(Hue:string,Maybe:string?,Count:number) {",'const Local:string="#123456"',"const Computed:string?=Maybe","style Ink {"," fill: Local,","}","point Mark[Ink]=coordinate(x:0,y:0)","}",'instance Use=Pattern(Hue:"#112233",Maybe:"#445566",Count:2)'].join("\n");
 for(const name of ["Hue","Maybe","Computed","Local"]){
  const source=head.replace("fill: Local,",`fill: ${name},`),session=createNuiLanguageSession(source,{stagedRootScalarReferenceRoles:true});
  const from=source.indexOf(`fill: ${name}`)+6;expect(session.diagnostics().filter(row=>row.severity==="error"),name).toEqual([]);
  const result=session.completion(from),candidate=result?.candidates.find(row=>row.kind==="binding"&&row.label===name);expect(candidate,name).toBeDefined();
  const range=result!.replacementRange;expect(source.slice(range.from,range.to)).toBe(name);
  const definition=session.definition(from+1);const expected=name==="Hue"||name==="Maybe"?source.indexOf(`${name}:`,source.indexOf("module Pattern")):source.indexOf(`const ${name}:`,source.indexOf("module Pattern"))+6;
  if(name!=="Local")expect(definition?.declarationRange,name).toEqual({from:expected,to:expected+name.length});
  else {
    const snapshot={normalizedSource:source,sourceRevision:1},preparsed=parseDslSnapshot(snapshot,true,true);
    const compiled=compileDslDocument(source,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3061-paint:${i}`]))});
    const actual=compiled.document?.modifiers??[];expect(actual,name).toEqual(expect.arrayContaining([expect.objectContaining({fill:{kind:"fixed",hex:"#123456"},scalarSources:expect.objectContaining({fill:expect.objectContaining({name:"Local"})})})]));
  }
 }
});

const assertCompleted=(marked:string,result:NonNullable<ReturnType<typeof query>>,label:string)=>{
 const raw=marked.replace("|",""),candidate=result.candidates.find(c=>c.label===label);expect(candidate,label).toBeDefined();
 const range=result.replacementRange,edited=raw.slice(0,range.from)+dslCompletionInsertionTextFor(candidate!,result.category,range,raw)+raw.slice(range.to);
 expect(createNuiLanguageSession(edited,{stagedRootScalarReferenceRoles:true}).diagnostics().filter(d=>d.severity==="error"),edited).toEqual([]);
 return edited;
};
it.each(["width:|1px","color:|accent","fill:|"])("#3061 no-space Style value replacement never consumes property: %s",line=>{
 const marked="nui 1\nstyle Ink {\n "+line+"\n}",raw=marked.replace("|",""),pos=marked.indexOf("|"),res=query(marked);
 expect(res?.category).toBe("modifierValue");expect(res?.replacementRange).toEqual({from:pos,to:raw.indexOf("\n",pos)});assertCompleted(marked,res!,res!.candidates[0]!.label);
});
it.each(["Marks[2]","Marks[999]","Marks[-1]"])("#3061 known unavailable ordinal %s has no Style property candidates",receiver=>{
 const res=query(drawable+`\nconst Result:number=${receiver}#style#|`);
 expect(res?.candidates.filter(c=>c.label==="width"||c.label==="fillOpacity")??[]).toEqual([]);
});
it.each(["const Bad:string?=123","const Bad:string?=Unknown",'const Bad:string?="nonsense"','const Invalid:string?="nonsense"\nconst Bad:string?=Invalid'])("#3061 invalid optional local paint is excluded: %s",declaration=>{
 const raw=["nui 1","module M() {",declaration,"style Ink {"," fill: |","}","point P[Ink]=coordinate(x:0,y:0)","}","instance I=M()"].join("\n");
 expect(query(raw)?.candidates.some(c=>c.kind==="binding"&&c.label==="Bad")??false).toBe(false);
});
it.each([["color",["color"]],["fill",["color","fill"]]] as const)("#3061 Style %s reads correct effective paint fields", (key,expected)=>{
 const marked=`nui 1\nline Edge=segment(start:(0,0),end:(10,0))\nstyle Ink {\n ${key}:Edge#style#|\n}`,res=query(marked);
 expect(res?.category,JSON.stringify(res)).toBe("elementParameter");expect(res?.candidates.map(c=>c.label).sort()).toEqual([...expected].sort());
 const pos=marked.indexOf("|");expect(res?.replacementRange).toEqual({from:pos,to:pos});for(const label of expected)assertCompleted(marked,res!,label);
});
it.each([
 ["number",["width","fillOpacity"]],
 ["string",["color"]],
 ["string?",["color","fill"]]
] as const)("#3061 Module argument uses typed Style property authority %s",(type,expected)=>{
 const marked=`nui 1\nline Edge=segment(start:(0,0),end:(10,0))\nmodule M(x:${type}) {\npoint P=coordinate(x:0,y:0)\n}\ninstance X=M(x:Edge#style#|)`;
 const res=query(marked);expect(res?.category,JSON.stringify(res)).toBe("elementParameter");
 expect(res?.candidates.map(c=>c.label).sort()).toEqual([...expected].sort());
 const pos=marked.indexOf("|");expect(res?.replacementRange).toEqual({from:pos,to:pos});for(const label of expected)assertCompleted(marked,res!,label);
});

it.each(["|","G|","|none","G|ood"])("#3061 incomplete paint still uses the exact Module authoring scope %s",fill=>{
 const marked=["nui 1","module M(C:string?,D:string) {","const Good:string?=C",'const Fixed:string="#112233"',"style Ink {"," fill: "+fill,"}","point P[Ink]=coordinate(x:0,y:0)","}",'instance X=M(C:none,D:"#445566")'].join("\n");
 const result=query(marked);
 expect(result?.candidates.filter(c=>c.kind==="binding").map(c=>c.label).sort()).toEqual(["C","D","Fixed","Good"]);
});

it.each([
 ["color: Edge#|",["style"]],
 ["color: Edge#sty|le#color",["style"]],
 ['color: Edge#style#f|ill ?? "#000000"',['fill']],
 ['color: Edge#style#| ?? "#000000"',['fill']],
 ['fill: Edge#style#f|ill ?? "#000000"',['fill']]
] as const)("#3061 dependent paint namespaces and coalesce preserve valid candidates %s",(line,expected)=>{
 const marked=`nui 1\nline Edge=segment(start:(0,0),end:(10,0))\nstyle Ink {\n ${line}\n}`,res=query(marked);
 expect(res?.category,JSON.stringify(res)).toBe("elementParameter");expect(res?.candidates.map(c=>c.label)).toEqual([...expected]);
 if(!line.endsWith("#|"))for(const label of expected)assertCompleted(marked,res!,label);
});

it.each([
 ["color: Edge#style#co|lor // retain", "color"],
 ["fill: Edge#style#fi|ll /* retain */", "fill"],
 ['color: Edge#style#f|ill ?? "#000000" // retain', "fill"],
 ['fill: Edge#style#f|ill ?? "#000000" /* retain */', "fill"]
] as const)("#3061 paint reads ignore comment text and preserve its physical spelling %s",(line,label)=>{
 const marked=`nui 1\nline Edge=segment(start:(0,0),end:(10,0))\nstyle Ink {\n ${line}\n}`,res=query(marked);
 expect(res?.candidates.map(row=>row.label)).toContain(label);
 expect(assertCompleted(marked,res!,label)).toContain("retain");
});
it.each(["Unknown","true","1+Unknown","1+true"])("#3061 unresolved or wrong-type occurrence selector %s is not advertised",ordinal=>{
 expect(query(drawable+`\nconst Result:number=Marks[${ordinal}]#style#|`)?.candidates??[]).toEqual([]);
});
it.each(["N","N+0","1+0"])("#3061 resolved numeric occurrence selector %s retains properties",ordinal=>{
 const marked=drawable+`\nconst N:number=1\nconst Result:number=Marks[${ordinal}]#style#|`,res=query(marked);
 expect(res?.candidates.map(row=>row.label).sort()).toEqual(["fillOpacity","width"]);assertCompleted(marked,res!,"width");
});
it("#3061 numeric geometry property selector is resolved through the same typed property authority",()=>{
 const marked=drawable+"\npoint Index=coordinate(x:1,y:0)\nconst Result:number=Marks[Index#x]#style#|",res=query(marked);
 expect(res?.candidates.map(row=>row.label).sort()).toEqual(["fillOpacity","width"]);assertCompleted(marked,res!,"width");
});
it("#3061 Module numeric ordinal parameter is resolved inside its own lexical scope",()=>{
 const marked="nui 1\nmodule M(N:number){\nfor i in range(min:0,max:1,step:1){\nline Marks=segment(start:(0,i),end:(10,i))\n}\nconst Result:number=Marks[N]#style#|\n}\ninstance X=M(N:1)",res=query(marked);
 expect(res?.candidates.map(row=>row.label).sort()).toEqual(["fillOpacity","width"]);assertCompleted(marked,res!,"width");
});
it.each(["Index#x","Index#x+0"])("#3061 local Module geometry property ordinal %s requires no materialized model ID",ordinal=>{
 const marked=`nui 1\nmodule M(){\npoint Index=coordinate(x:1,y:0)\nfor i in range(min:0,max:1,step:1){\nline Local=segment(start:(0,i),end:(10,i))\n}\nconst Result:number=Local[${ordinal}]#style#|\n}\ninstance X=M()`,res=query(marked);
 expect(res?.candidates.map(row=>row.label).sort()).toEqual(["fillOpacity","width"]);assertCompleted(marked,res!,"width");
});
