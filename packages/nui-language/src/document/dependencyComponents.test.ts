import { describe, expect, it } from "vitest";
import { findDirectedDependencyComponents } from "./dependencyComponents";

describe("directed dependency components", () => {
 it("shared cycle analysis supports long chains without recursion and visits each owner once",()=>{
  const ids=Array.from({length:5000},(_,i)=>String(i)); const visited=new Set<string>();
  const components=findDirectedDependencyComponents(ids,id=>{expect(visited.has(id)).toBe(false);visited.add(id);return [String((Number(id)+1)%ids.length)];});
  expect(components).toEqual([{ids,isCycle:true}]);expect(visited.size).toBe(ids.length);
 });
});
