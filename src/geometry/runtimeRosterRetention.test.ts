import {expect,it} from "vitest";
import {retainRuntimeMap,retainRuntimeSet} from "./runtimeRosterRetention";

it("requires exactly the compiler-proved additions/removals and exact retained data",()=>{
  const old=new Map([["keep",{x:20}],["remove",{x:10}]]);
  const next=new Map([["keep",{x:20}],["add",{x:50}]]);
  const delta={added:new Set(["add"]),removed:new Set(["remove"])};
  const unchanged=()=>false;
  expect(retainRuntimeMap(old,next,unchanged,undefined,false,delta)).toBe(true);
  expect(retainRuntimeMap(old,next,unchanged)).toBe(false);
  expect(retainRuntimeMap(old,[...next,["keep",{x:20}]] as never,unchanged,undefined,false,delta)).toBe(false);
  expect(retainRuntimeMap(old,new Map([["keep",{x:20}]]),unchanged,undefined,false,delta)).toBe(false);
  expect(retainRuntimeMap(old,new Map([...next,["surprise",{x:20}]]),unchanged,undefined,false,delta)).toBe(false);
  expect(retainRuntimeMap(old,new Map([...next,["keep",{x:20+1e-12}]]),unchanged,undefined,false,delta)).toBe(false);
  expect(retainRuntimeMap(old,new Map([...next,["keep",{x:20+1e-12}]]),key=>key==="keep",undefined,false,delta)).toBe(true);
  expect(retainRuntimeSet(new Set(old.keys()),new Set(next.keys()),delta)).toBe(true);
  expect(retainRuntimeSet(new Set(old.keys()),new Set(["keep"]),delta)).toBe(false);
  expect(retainRuntimeSet(new Set(old.keys()),new Set(["keep","add","surprise"]),delta)).toBe(false);
});
