import {expect,it} from "vitest";
import {compileDslDocument,parseDslSnapshot,createModuleSemanticRangeIndex} from "@nuinuicad/nui-language";
import {analyzeModuleSemanticRename,compileSameGraphSourceCandidate} from "@nuinuicad/nui-language/document";
const source=["nui 1","module M(input: path) {",
  "style Unused {","width: 1px,","}","const Amount:number=0.5",
  "point P=onLine(from:input#start,ratio:Amount)","}","line Guide=segment(start:(0,0),end:(10,0))",
  "instance I=M(input:Guide)"].join("\n");
const build=(text=source)=>{
 const parsed=parseDslSnapshot({normalizedSource:text,sourceRevision:1},true,true);
 const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:1,namespaceTransition:true,stagedRootScalarReferenceRoles:true,
   assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"audit:"+i]))});
 expect(compiled.diagnostics.map(d=>[d.code,d.severity])).toEqual([["unused-drawing-style","warning"]]);
 return compiled;
};
it.each(["parameter","constant","point","definition","instance"] as const)("#2914 preserves unchanged warning for %s",kind=>{
 const compiled=build();
 const id=(name:string)=>compiled.statementMap!.statementIdByStatementIndex!.get(compiled.statements.findIndex(s=>s.name===name))!;
 const target=kind==="parameter"?{kind:"moduleParameter" as const,slot:{definitionStatementId:id("M"),parameterIndex:0}}
    :kind==="definition"?{kind:"moduleDefinition" as const,statementId:id("M")}
    :kind==="instance"?{kind:"moduleInstance" as const,statementId:id("I")}
    :{kind:"moduleSource" as const,statementId:id(kind==="constant"?"Amount":"P")};
 expect(analyzeModuleSemanticRename(source,compiled,target,"Renamed")).toMatchObject({verdict:"ok"});
});
it.each(["changed-message","changed-kind","changed-severity","missing-span","stale-span","duplicate-count","removed","prior-duplicate","prior-error"] as const)("#2914 rejects %s diagnostics",variant=>{
 let compiled=build();
 const target={kind:"moduleSource" as const,statementId:compiled.statementMap!.statementIdByStatementIndex!.get(compiled.statements.findIndex(s=>s.name==="Amount"))!};
 if(variant==="prior-duplicate")compiled={...compiled,diagnostics:[...compiled.diagnostics,...compiled.diagnostics]};
 if(variant==="prior-error")compiled={...compiled,diagnostics:[...compiled.diagnostics,{...compiled.diagnostics[0]!,severity:"error"}]};
 const result=analyzeModuleSemanticRename(source,compiled,target,"Renamed",{compileCandidate:(text,before)=>{
   const next=compileSameGraphSourceCandidate(text,before);if(!next)return next;
   const warning=next.diagnostics[0]!;
   const diagnostics=variant==="changed-message"?[{...warning,message:"different"}]
     :variant==="changed-kind"?[{...warning,code:"different"}]
     :variant==="changed-severity"?[{...warning,severity:"error" as const}]
     :variant==="missing-span"?[{...warning,physicalSpan:undefined}]
     :variant==="stale-span"?[{...warning,physicalSpan:{...warning.physicalSpan!,sourceRevision:99}}]
     :variant==="duplicate-count"?[warning,warning]
     :variant==="removed"?[]:next.diagnostics;
   return {...next,diagnostics};
 }});
 expect(result.verdict).toBe("rejected");
});

it("#2914 distinguishes equal-warning text from two different namespace owners",()=>{
  const text=source.replace("const Amount:number=0.5","namespace Second {\nstyle Unused {\nwidth: 1px,\n}\n}\nconst Amount:number=0.5");
  const parsed=parseDslSnapshot({normalizedSource:text,sourceRevision:1},true,true);
  const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:1,namespaceTransition:true,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"two:"+i]))});
  expect(compiled.diagnostics.map(d=>[d.code,d.severity,d.message])).toEqual([
    ["unused-drawing-style","warning",compiled.diagnostics[0]?.message],
    ["unused-drawing-style","warning",compiled.diagnostics[0]?.message]
  ]);
  const target={kind:"moduleParameter" as const,slot:{definitionStatementId:"two:1",parameterIndex:0}};
  expect(analyzeModuleSemanticRename(text,compiled,target,"new_long_input_name",{compileCandidate:(edited,before)=>{
    const next=compileSameGraphSourceCandidate(edited,before);
    return next?{...next,diagnostics:[...next.diagnostics].reverse()}:null;
  }}).verdict).toBe("ok");
  const invalid=analyzeModuleSemanticRename(text,compiled,target,"new_long_input_name",{
    compileCandidate:(edited,before)=>{
      const next=compileSameGraphSourceCandidate(edited,before);
      return next?{...next,diagnostics:[next.diagnostics[0]!,next.diagnostics[0]!]}:null;
    }
  });
  expect(invalid.verdict).toBe("rejected");
});

it("#2914 preserves the previous true scope and capture refusals",()=>{
  const original=build();
  expect(analyzeModuleSemanticRename(source,original,{kind:"moduleParameter",slot:{definitionStatementId:"audit:1",parameterIndex:0}},"Amount"))
    .toMatchObject({verdict:"rejected",reason:"same-scope-collision"});
  const text=source.replace("point P=onLine(from:input#start,ratio:Amount)","namespace Inner {\nconst Replacement:number=1\npoint P=onLine(from:input#start,ratio:Amount)\n}");
  const compiled=build(text);
  const target={kind:"moduleParameter" as const,slot:{definitionStatementId:"audit:1",parameterIndex:0}};
  expect(analyzeModuleSemanticRename(text,compiled,target,"Replacement").verdict).toBe("rejected");
  expect(analyzeModuleSemanticRename(text+"\n",compiled,target,"Renamed").verdict).toBe("rejected");
});

it.each([
  ["number","point P=coordinate(x:input,y:0)","5"],
  ["boolean","if (input) {\npoint P=coordinate(x:2,y:3)\n}","true"],
  ["string","text L=label(text:input,anchor:(0,0),size:3)",'"abc"'],
  ["point","point P=offset(from:input,dx:1,dy:2)","Anchor"],
  ["path","point P=onLine(from:input#start,ratio:0.5)","Guide"]
])("#2914 same warning does not depend on parameter type %s",(type,body,arg)=>{
  const text=["nui 1",`module M(input: ${type}) {`,"style Unused {","width: 1px,","}",body,"}",
    "point Anchor=coordinate(x:0,y:0)","line Guide=segment(start:Anchor,end:(10,0))",`instance I=M(input:${arg})`].join("\n");
  const compiled=build(text);
  const target={kind:"moduleParameter" as const,slot:{definitionStatementId:"audit:1",parameterIndex:0}};
  expect(analyzeModuleSemanticRename(text,compiled,target,"new_long_input").verdict).toBe("ok");
});


it("#2914 supports a local Module export alias without touching the backing declaration",()=>{
  const text=source.replace("point P=onLine(from:input#start,ratio:Amount)","point P=onLine(from:input#start,ratio:Amount)\nexport { Public: P }")
    +"\npoint Read=offset(from:I.Public,dx:1,dy:2)";
  const compiled=build(text);
  const from=text.lastIndexOf("Public");
  const target=createModuleSemanticRangeIndex(compiled).tokens.find(token=>token.from===from)?.target;
  expect(target?.kind).toBe("moduleExportSlot");
  const result=analyzeModuleSemanticRename(text,compiled,target!,"Visible");
  expect(result.verdict).toBe("ok");
  if(result.verdict==="ok")expect(result.entries.map(entry=>entry.oldName)).toEqual(["Public","Public"]);
});
