import { describe,expect,it } from "vitest";
import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";

const query=(text:string,expectedText:string,proveCandidate:Parameters<typeof referenceSpellingCandidateEdits>[0]["proveCandidate"],shortenOnly=false)=>{
  const from=text.indexOf(expectedText),range={from,to:from+expectedText.length};
  return referenceSpellingCandidateEdits({source:{normalizedSource:text,sourceRevision:8},range,expectedText,
    segments:["Front","Sub","A"],expansionAbsolute:true,shortenOnly,proveCandidate});
};

describe("shared reference spelling direction policy",()=>{
  it("tries the shortest suffix but retains qualification if the naked name is captured",()=>{
    const seen:string[]=[];
    const result=query("line L = segment(start: ::Front::Sub::A, end: P)","::Front::Sub::A",(_candidate,spelling)=>{
      seen.push(spelling);return spelling==="Sub::A"||spelling==="Front::Sub::A";
    });
    expect(seen).toEqual(["A","Sub::A"]);
    expect(result).toEqual({shorten:{from:24,to:39,expectedText:"::Front::Sub::A",newText:"Sub::A"}});
  });
  it("expands only the candidate proven in the same semantic scope",()=>{
    const text="from: Sub::A";
    expect(query(text,"Sub::A",(_,spelling)=>spelling==="::Front::Sub::A")).toEqual({
      expand:{from:6,to:12,expectedText:"Sub::A",newText:"::Front::Sub::A"}
    });
    expect(query(text,"Sub::A",()=>false)).toEqual({});
  });
  it("respects the compact named-argument colon and shorten-only policy",()=>{
    expect(query("from:Sub::A","Sub::A",(_,spelling)=>spelling==="::Front::Sub::A")).toEqual({});
    expect(query("from: Sub::A","Sub::A",(_,spelling)=>spelling==="::Front::Sub::A",true)).toEqual({});
  });
});
