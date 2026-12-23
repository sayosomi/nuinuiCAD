import { describe, expect, it } from "vitest";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";

const props=(source:string,token:string)=>createNuiLanguageSession(source,{stagedRootScalarReferenceRoles:true})
  .completion(source.lastIndexOf(token)+token.length)?.candidates.map(candidate=>candidate.label)??[];

describe("numeric property completion from canonical lexical source",()=>{
  it.each([1,5])("uses exact namespace ownership at depth %s, not runtime parents",depth=>{
    const names=Array.from({length:depth},(_,i)=>"N"+i);
    const before=["nui 1",...names.map(n=>"namespace "+n+" {"),"line AB=segment(start:(0,0),end:(10,0))"].join("\n");
    expect(props(before+"\nconst Length:number=AB#length\n"+names.map(()=>"}").join("\n"),"AB#")).toContain("length");
    const after=before+"\n"+names.map(()=>"}").join("\n")+"\n";
    expect(props(after+"const Length:number=AB#length","AB#")).not.toContain("length");
    expect(props(after+"const Length:number="+names.join("::")+"::AB#length","AB#")).toContain("length");
  });
  it("offers the exact line metrics of a Japanese declaration",()=>{
    const source="nui 1\nline 外周=segment(start:(0,0),end:(10,0))\nconst 長さ:number=外周#length";
    expect(props(source,"外周#")).toContain("length");
    expect(props(source,"外周#")).toContain("startAngleDeg");
  });
});
