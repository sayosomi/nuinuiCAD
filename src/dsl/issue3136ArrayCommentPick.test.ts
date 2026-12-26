import {expect,it} from "vitest";
import {compileDslDocument,parseDslSnapshot,queryDslReferencePickTargetResolution} from "@nuinuicad/nui-language";
const state=(raw:string,revision=1)=>{const source={normalizedSource:raw,sourceRevision:revision},preparsed=parseDslSnapshot(source,true,true);const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3136:${i}`]))});return {source,compiled,semantic:{sourceRevision:revision,compiled}};};
const raw=["nui 1","point P = coordinate(x: 0, y: 0)","point Q = coordinate(x: 10, y: 5)","const Result: path = polyline(","  points: [","    P, // 出発","    Q, // 折り返し","    ::P, // 帰着","  ],","  closed: false",")","path Out = from(source: Result)"].join("\n");
const variants=[raw,raw.replace("const Result: path = polyline","line Result = polyline"),["nui 1","line P=segment(start:(0,0),end:(10,0))","line Q=segment(start:(10,0),end:(10,5))","const Result:path=join(paths:[","P, // 出発","Q, // 折り返し","::P, // 帰着", "], closed:false)","path Out=from(source:Result)"].join("\n"),["nui 1","line P=segment(start:(0,0),end:(10,0))","line Q=segment(start:(10,0),end:(10,5))","const Result:path=offset(sources:[","P, // 出発","Q, // 折り返し","::P, // 帰着", "], distance:2,side:@left,closed:false)","path Out=from(source:Result)"].join("\n")];
it.each(variants)("#3136 every comment offset inside a proven ordered array uses the exact whole-list target",text=>{
 const current=state(text);expect(current.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);const open=text.indexOf("["),initial=queryDslReferencePickTargetResolution({...current,position:open});expect(initial.kind).toBe("target");if(initial.kind!=="target")throw Error("expected target");expect(initial.target.multiplicity).toBe("multiple");expect(text.slice(initial.target.range.from,initial.target.range.to).startsWith("[")).toBe(true);
 for(const name of ["出発","折り返し","帰着"]){const start=text.indexOf("// "+name),end=text.indexOf("\n",start);for(let i=start;i<=end;i++){const result=queryDslReferencePickTargetResolution({...current,position:i});expect(result,`${name} at ${i}`).toEqual(initial);}}
});
it("#3136 outside comments, full stale snapshot, and comment-only line cannot select a neighboring array",()=>{
 const text=raw.replace("  points: [","  // before\n  points: [").replace("    Q, // 折り返し","    // P or <?> misleading\n    Q, // 折り返し").replace("  ],","  ], // after").replace("path Out = from(source: Result)","path Out = from(source: Result) // end");const current=state(text);
 for(const marker of ["before","misleading","after","// end"]){const result=queryDslReferencePickTargetResolution({...current,position:text.indexOf(marker)+2});expect(result.kind==="target"&&result.target.multiplicity==="multiple",marker).toBe(false);}
 expect(queryDslReferencePickTargetResolution({...current,position:text.indexOf("出発"),source:{normalizedSource:text,sourceRevision:2}})).toEqual({kind:"none"});
});

it.each([false,true])("#3136 preceding block trivia is skipped but duplicate argument ownership is rejected (drawable=%s)",drawable=>{
 const text=(drawable?raw.replace("const Result: path = polyline","line Result = polyline"):raw).replace("P, // 出発","P, /* before */ // 出発"),current=state(text);expect(current.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const expected=queryDslReferencePickTargetResolution({...current,position:text.indexOf("[")});const start=text.indexOf("// 出発"),end=text.indexOf("\n",start);for(let position=start;position<=end;position++)expect(queryDslReferencePickTargetResolution({...current,position})).toEqual(expected);
 const duplicate=text.replace("  closed: false","  points: [P,Q],\n  closed: false"),other=state(duplicate);expect(other.compiled.diagnostics.some(d=>d.code==="construction-argument-duplicate")).toBe(true);
 const comment=duplicate.indexOf("// 出発"),stop=duplicate.indexOf("\n",comment);for(let position=comment;position<=stop;position++){const result=queryDslReferencePickTargetResolution({...other,position});expect(result.kind==="target"&&result.target.multiplicity==="multiple").toBe(false);}
});
