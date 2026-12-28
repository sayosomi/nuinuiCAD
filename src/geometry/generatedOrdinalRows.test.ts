import {describe,expect,it} from "vitest";
import {ScopedGeneratedExpectedCounts} from "./generatedOrdinalRows";

describe("scoped generated ordinal count receipts",()=>{
  it("distinguishes pending future invocation, known empty and ambiguity, isolated by Module call",()=>{
    const counts=new ScopedGeneratedExpectedCounts();
    for(const scope of ["a","b"]){
      counts.record(scope,"outer",scope+"outer",undefined,2,[]);
      counts.record(scope,"inner",scope+"first","outer",1,["point"],{runtimeLoop:scope+"outer",ordinal:0});
      expect(counts.receipt(scope,"point")).toEqual({kind:"pending"});
    }
    counts.record("a","inner","asecond","outer",0,["point"],{runtimeLoop:"aouter",ordinal:1});
    expect(counts.receipt("a","point")).toEqual({kind:"complete",count:1});
    expect(counts.receipt("b","point")).toEqual({kind:"pending"});
    counts.record("b","inner","bsecond","outer",1,["point"],{runtimeLoop:"bouter",ordinal:1});
    expect(counts.receipt("b","point")).toEqual({kind:"complete",count:2});
  });
  it("rejects failed, conflicting and foreign actual invocation evidence",()=>{
    const counts=new ScopedGeneratedExpectedCounts();
    for(const scope of ["failed","conflict","foreign"]){
      counts.record(scope,"outer",scope+"outer",undefined,2,[]);
      counts.record(scope,"inner",scope+"first","outer",1,["point"],{runtimeLoop:scope+"outer",ordinal:0});
    }
    counts.record("failed","inner","second","outer","failed",["point"],{runtimeLoop:"failedouter",ordinal:1});
    counts.record("conflict","inner","conflictfirst","outer",0,["point"],{runtimeLoop:"conflictouter",ordinal:0});
    counts.record("foreign","inner","second","outer",0,["point"],{runtimeLoop:"failedouter",ordinal:1});
    for(const scope of ["failed","conflict","foreign"])expect(counts.receipt(scope,"point")).toEqual({kind:"failed"});
  });
});
